use std::future::Future;
use std::net::Shutdown;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use db_core::{SshHostKeyQuestion, SshTunnelAuth, SshTunnelConfig};
use russh::keys::ssh_key::private::Ed25519Keypair;
use russh::keys::ssh_key::{Algorithm, EcdsaCurve, HashAlg, LineEnding};
use russh::keys::PrivateKey;
use russh::server::{Auth, ChannelOpenHandle, Config, Handler, Msg, Session, VerifiedPublicKey};
use russh::{Channel, ChannelOpenFailure};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::task::{JoinHandle, JoinSet};
use tokio::time::{sleep, timeout};

use super::{HostKey, HostKeys, Limits, OpenError, SshTunnel};

const USER: &str = "tunnel";
const PASSWORD: &str = "tunnel-test";
const PAUSE: Duration = Duration::from_millis(500);
const PATIENCE: Duration = Duration::from_secs(20);

struct SshServer {
    port: u16,
    task: JoinHandle<()>,
    sockets: Arc<Mutex<Vec<std::net::TcpStream>>>,
    logins: Arc<AtomicU32>,
}

impl Drop for SshServer {
    fn drop(&mut self) {
        self.task.abort();
        for socket in self.sockets.lock().unwrap().iter() {
            let _ = socket.shutdown(Shutdown::Both);
        }
    }
}

impl SshServer {
    async fn start() -> Self {
        Self::with(Behaviour::default(), |_| {}).await
    }

    async fn with(behaviour: Behaviour, configure: impl FnOnce(&mut Config)) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let mut config = Config::default();
        config.keys = vec![server_key()];
        config.auth_rejection_time = Duration::ZERO;
        configure(&mut config);
        let config = Arc::new(config);
        let refusals = Arc::new(Mutex::new(behaviour.refused_channels));
        let sockets = Arc::new(Mutex::new(Vec::new()));
        let opened = sockets.clone();
        let logins = Arc::new(AtomicU32::new(0));
        let tried = logins.clone();
        let task = tokio::spawn(async move {
            while let Ok((stream, _)) = listener.accept().await {
                let stream = stream.into_std().unwrap();
                opened.lock().unwrap().push(stream.try_clone().unwrap());
                let stream = TcpStream::from_std(stream).unwrap();
                let config = config.clone();
                let forwarder = Forwarder {
                    refusals: refusals.clone(),
                    channel_delay: behaviour.channel_delay,
                    logins: tried.clone(),
                };
                tokio::spawn(async move {
                    if let Ok(session) = russh::server::run_stream(config, stream, forwarder).await
                    {
                        let _ = session.await;
                    }
                });
            }
        });
        Self {
            port,
            task,
            sockets,
            logins,
        }
    }

    fn config(&self, password: &str) -> SshTunnelConfig {
        config_for(self.port, password)
    }

    async fn tunnel_to(&self, destination: u16) -> SshTunnel {
        SshTunnel::open(
            &self.config(PASSWORD),
            trusting(server_key()),
            "127.0.0.1",
            destination,
        )
        .await
        .unwrap()
    }

    /// Tries to log in and returns the question about the key, or `None` when the login went through.
    async fn question(&self, host_keys: HostKeys) -> Option<SshHostKeyQuestion> {
        let opened = SshTunnel::open(&self.config(PASSWORD), host_keys, "127.0.0.1", 1).await;
        match opened {
            Ok(_) => None,
            Err(OpenError::HostKey { question, offered }) => {
                assert_eq!(question.offered, offered.info());
                Some(*question)
            }
            Err(OpenError::Failed(message)) => panic!("{message}"),
        }
    }

    fn logins(&self) -> u32 {
        self.logins.load(Ordering::SeqCst)
    }
}

#[derive(Default)]
struct Behaviour {
    refused_channels: u32,
    channel_delay: Duration,
}

struct Forwarder {
    logins: Arc<AtomicU32>,
    channel_delay: Duration,
    refusals: Arc<Mutex<u32>>,
}

impl Handler for Forwarder {
    type Error = russh::Error;

    async fn auth_password(&mut self, user: &str, password: &str) -> Result<Auth, Self::Error> {
        self.logins.fetch_add(1, Ordering::SeqCst);
        if user == USER && password == PASSWORD {
            Ok(Auth::Accept)
        } else {
            Ok(Auth::reject())
        }
    }

    async fn auth_publickey(
        &mut self,
        user: &str,
        key: VerifiedPublicKey<'_>,
    ) -> Result<Auth, Self::Error> {
        self.logins.fetch_add(1, Ordering::SeqCst);
        if user == USER && key.public_key.key_data() == client_key().public_key().key_data() {
            Ok(Auth::Accept)
        } else {
            Ok(Auth::reject())
        }
    }

    async fn channel_open_direct_tcpip(
        &mut self,
        channel: Channel<Msg>,
        host: &str,
        port: u32,
        _originator: &str,
        _originator_port: u32,
        reply: ChannelOpenHandle,
        _session: &mut Session,
    ) -> Result<(), Self::Error> {
        sleep(self.channel_delay).await;
        let refused = {
            let mut left = self.refusals.lock().unwrap();
            let refused = *left > 0;
            *left = left.saturating_sub(1);
            refused
        };
        if refused {
            reply.reject(ChannelOpenFailure::ConnectFailed).await;
            return Ok(());
        }
        let mut destination = TcpStream::connect((host, port as u16)).await?;
        reply.accept().await;
        tokio::spawn(async move {
            let mut channel = channel.into_stream();
            let _ = tokio::io::copy_bidirectional(&mut channel, &mut destination).await;
        });
        Ok(())
    }
}

fn server_key() -> PrivateKey {
    PrivateKey::from(Ed25519Keypair::from_seed(&[7; 32]))
}

fn other_key() -> PrivateKey {
    PrivateKey::from(Ed25519Keypair::from_seed(&[8; 32]))
}

fn fingerprint(key: &PrivateKey) -> String {
    key.fingerprint(HashAlg::Sha256).to_string()
}

fn public_text(key: &PrivateKey) -> String {
    let text = key.public_key().to_openssh().unwrap();
    text.split(' ').take(2).collect::<Vec<_>>().join(" ")
}

fn trusting(key: PrivateKey) -> HostKeys {
    HostKeys {
        saved: Some(HostKey::parse(&public_text(&key)).unwrap()),
        known_hosts: None,
    }
}

struct KnownHostsFile(PathBuf);

impl KnownHostsFile {
    fn listing(port: u16, key: &PrivateKey) -> Self {
        let path = std::env::temp_dir().join(format!("bizzi-known-hosts-{}", uuid::Uuid::new_v4()));
        std::fs::write(&path, format!("[127.0.0.1]:{port} {}\n", public_text(key))).unwrap();
        Self(path)
    }
}

impl Drop for KnownHostsFile {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

fn failure(error: OpenError) -> String {
    match error {
        OpenError::Failed(message) => message,
        OpenError::HostKey { question, .. } => panic!("{question:?}"),
    }
}

fn client_key() -> PrivateKey {
    PrivateKey::from(Ed25519Keypair::from_seed(&[9; 32]))
}

fn config_for(port: u16, password: &str) -> SshTunnelConfig {
    SshTunnelConfig {
        host: "127.0.0.1".into(),
        port,
        user: USER.into(),
        auth: SshTunnelAuth::Password {
            password: password.into(),
        },
    }
}

async fn destination<F, Fut>(serve: F) -> u16
where
    F: Fn(TcpStream) -> Fut + Send + 'static,
    Fut: Future<Output = ()> + Send + 'static,
{
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(async move {
        while let Ok((stream, _)) = listener.accept().await {
            tokio::spawn(serve(stream));
        }
    });
    port
}

async fn echo(mut stream: TcpStream) {
    let (mut read, mut write) = stream.split();
    let _ = tokio::io::copy(&mut read, &mut write).await;
}

async fn connect(tunnel: &SshTunnel) -> TcpStream {
    TcpStream::connect(("127.0.0.1", tunnel.local_port()))
        .await
        .unwrap()
}

async fn round_trip(stream: &mut TcpStream, message: &[u8]) {
    let mut reply = vec![0; message.len()];
    timeout(PATIENCE, async {
        stream.write_all(message).await.unwrap();
        stream.read_exact(&mut reply).await.unwrap();
    })
    .await
    .expect("no reply through the tunnel");
    assert_eq!(reply, message);
}

// A prime period, so a lost or repeated block never lines up with the pattern again.
fn pattern(len: usize) -> Vec<u8> {
    (0..len).map(|i| (i % 251) as u8).collect()
}

fn assert_same_bytes(actual: &[u8], expected: &[u8]) {
    assert_eq!(actual.len(), expected.len());
    assert!(actual == expected, "the bytes changed on the way");
}

async fn expect_closed(stream: &mut TcpStream) {
    let mut byte = [0; 1];
    let read = timeout(PATIENCE, stream.read(&mut byte))
        .await
        .expect("the connection stayed open");
    assert!(matches!(read, Ok(0) | Err(_)), "{read:?}");
}

#[test]
fn ssh_backend_supports_ed25519_host_keys() {
    let session = ssh2::Session::new().unwrap();
    let algs = session.supported_algs(ssh2::MethodType::HostKey).unwrap();
    assert!(algs.contains(&"ssh-ed25519"), "{algs:?}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_second_connection_works_while_the_first_stays_open() {
    let server = SshServer::start().await;
    let tunnel = server.tunnel_to(destination(echo).await).await;

    let mut first = connect(&tunnel).await;
    round_trip(&mut first, b"first").await;
    let mut second = connect(&tunnel).await;
    round_trip(&mut second, b"second").await;
    round_trip(&mut first, b"first again").await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_large_result_arrives_whole() {
    let result = Arc::new(pattern(24 * 1024 * 1024));
    let sent = result.clone();
    let server = SshServer::start().await;
    let port = destination(move |mut stream| {
        let sent = sent.clone();
        async move {
            let _ = stream.write_all(&sent).await;
        }
    })
    .await;
    let tunnel = server.tunnel_to(port).await;

    let mut client = connect(&tunnel).await;
    let mut received = Vec::new();
    timeout(PATIENCE, client.read_to_end(&mut received))
        .await
        .expect("the result stalled")
        .unwrap();
    assert_same_bytes(&received, &result);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_large_statement_survives_a_destination_that_pauses() {
    let statement = pattern(24 * 1024 * 1024);
    let len = statement.len();
    let server = SshServer::start().await;
    // Answers with everything it got, so the test sees what the destination saw.
    let port = destination(move |mut stream| async move {
        sleep(PAUSE).await;
        let mut received = vec![0; len];
        if stream.read_exact(&mut received).await.is_ok() {
            let _ = stream.write_all(&received).await;
        }
    })
    .await;
    let tunnel = server.tunnel_to(port).await;

    let mut client = connect(&tunnel).await;
    let mut received = vec![0; len];
    timeout(PATIENCE, async {
        client.write_all(&statement).await.unwrap();
        client.read_exact(&mut received).await.unwrap();
    })
    .await
    .expect("the statement stalled");
    assert_same_bytes(&received, &statement);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_write_the_server_cannot_take_yet_is_not_dropped() {
    let statement = pattern(4 * 1024 * 1024);
    let len = statement.len();
    let server = SshServer::with(Behaviour::default(), |config| {
        config.window_size = 32 * 1024;
        config.channel_buffer_size = 1;
    })
    .await;
    let port = destination(move |mut stream| async move {
        sleep(PAUSE).await;
        let mut received = vec![0; len];
        if stream.read_exact(&mut received).await.is_ok() {
            let _ = stream.write_all(&received).await;
        }
    })
    .await;
    let tunnel = server.tunnel_to(port).await;

    let mut client = connect(&tunnel).await;
    let mut received = vec![0; len];
    timeout(PATIENCE, async {
        client.write_all(&statement).await.unwrap();
        client.read_exact(&mut received).await.unwrap();
    })
    .await
    .expect("the statement stalled");
    assert_same_bytes(&received, &statement);
}

#[tokio::test(flavor = "multi_thread")]
async fn connections_busy_in_both_directions_do_not_mix() {
    let server = SshServer::start().await;
    let tunnel = server.tunnel_to(destination(echo).await).await;

    let mut clients = JoinSet::new();
    for seed in 0..6u8 {
        let client = connect(&tunnel).await;
        clients.spawn(async move {
            let sent: Vec<u8> = pattern(4 * 1024 * 1024)
                .iter()
                .map(|byte| byte.wrapping_add(seed))
                .collect();
            let mut received = vec![0; sent.len()];
            let (mut read, mut write) = client.into_split();
            let (wrote, got) = tokio::join!(write.write_all(&sent), read.read_exact(&mut received));
            wrote.unwrap();
            got.unwrap();
            assert_same_bytes(&received, &sent);
        });
    }
    timeout(PATIENCE, async {
        while let Some(client) = clients.join_next().await {
            client.unwrap();
        }
    })
    .await
    .expect("the transfers stalled");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_client_that_stops_reading_does_not_hold_up_the_others() {
    let server = SshServer::start().await;
    let tunnel = server.tunnel_to(destination(echo).await).await;

    let stuck = connect(&tunnel).await;
    let (_unread, mut write) = stuck.into_split();
    let block = pattern(1024 * 1024);
    timeout(PATIENCE, async {
        while timeout(PAUSE, write.write_all(&block)).await.is_ok() {}
    })
    .await
    .expect("the tunnel never stopped taking data");

    let mut other = connect(&tunnel).await;
    round_trip(&mut other, b"still here").await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_refused_channel_closes_only_its_own_connection() {
    let server = SshServer::with(
        Behaviour {
            refused_channels: 1,
            ..Behaviour::default()
        },
        |_| {},
    )
    .await;
    let tunnel = server.tunnel_to(destination(echo).await).await;

    expect_closed(&mut connect(&tunnel).await).await;
    round_trip(&mut connect(&tunnel).await, b"second try").await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_closed_connection_reaches_the_destination() {
    let (closed, mut on_close) = tokio::sync::mpsc::unbounded_channel();
    let server = SshServer::start().await;
    let port = destination(move |stream| {
        let closed = closed.clone();
        async move {
            echo(stream).await;
            let _ = closed.send(());
        }
    })
    .await;
    let tunnel = server.tunnel_to(port).await;

    let mut client = connect(&tunnel).await;
    round_trip(&mut client, b"hello").await;
    drop(client);
    timeout(PATIENCE, on_close.recv())
        .await
        .expect("the destination was left with an open connection");
}

#[tokio::test(flavor = "multi_thread")]
async fn dropping_the_tunnel_lets_open_connections_finish() {
    let server = SshServer::start().await;
    let tunnel = server.tunnel_to(destination(echo).await).await;
    let port = tunnel.local_port();
    let mut client = connect(&tunnel).await;
    round_trip(&mut client, b"before").await;

    drop(tunnel);
    round_trip(&mut client, b"after").await;
    timeout(PATIENCE, async {
        while TcpStream::connect(("127.0.0.1", port)).await.is_ok() {
            sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .expect("the tunnel still accepts connections");
}

#[tokio::test(flavor = "multi_thread")]
async fn losing_the_ssh_server_closes_the_connections() {
    let server = SshServer::start().await;
    let tunnel = server.tunnel_to(destination(echo).await).await;
    let mut client = connect(&tunnel).await;
    round_trip(&mut client, b"hello").await;

    drop(server);
    expect_closed(&mut client).await;
    expect_closed(&mut connect(&tunnel).await).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_wrong_password_is_reported() {
    let server = SshServer::start().await;
    let error = SshTunnel::open(
        &server.config("wrong"),
        trusting(server_key()),
        "127.0.0.1",
        1,
    )
    .await
    .err()
    .unwrap();
    let error = failure(error);
    assert!(error.starts_with("SSH password auth failed: "), "{error}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_private_key_logs_in() {
    let path = std::env::temp_dir().join(format!("bizzi-tunnel-key-{}", uuid::Uuid::new_v4()));
    let pem = client_key().to_openssh(LineEnding::LF).unwrap();
    std::fs::write(&path, pem.as_bytes()).unwrap();
    let server = SshServer::start().await;
    let config = SshTunnelConfig {
        auth: SshTunnelAuth::PrivateKey {
            path: path.to_string_lossy().into_owned(),
            passphrase: None,
        },
        ..server.config("")
    };

    let opened = SshTunnel::open(
        &config,
        trusting(server_key()),
        "127.0.0.1",
        destination(echo).await,
    )
    .await;
    std::fs::remove_file(&path).unwrap();
    round_trip(&mut connect(&opened.unwrap()).await, b"hello").await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_distant_server_has_time_to_open_a_channel() {
    let behaviour = Behaviour {
        channel_delay: Duration::from_millis(250),
        ..Behaviour::default()
    };
    let server = SshServer::with(behaviour, |_| {}).await;
    let tunnel = server.tunnel_to(destination(echo).await).await;
    round_trip(&mut connect(&tunnel).await, b"far away").await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_server_that_never_answers_is_given_up_on() {
    let silent = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let config = config_for(silent.local_addr().unwrap().port(), PASSWORD);

    let limits = Limits {
        connect: PATIENCE,
        handshake: Duration::from_millis(300),
        authenticate: PATIENCE,
    };

    let opened = timeout(
        PATIENCE,
        SshTunnel::open_within(limits, &config, HostKeys::default(), "127.0.0.1", 1),
    )
    .await;
    // Frees the blocking thread, or a failure here would hang the test run.
    drop(silent);
    let error = failure(opened.expect("still waiting for the server").err().unwrap());
    assert!(error.starts_with("SSH handshake failed: "), "{error}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_server_seen_for_the_first_time_gets_no_login() {
    let server = SshServer::start().await;
    let question = server.question(HostKeys::default()).await.unwrap();
    assert_eq!(question.host, "127.0.0.1");
    assert_eq!(question.port, server.port);
    assert_eq!(question.offered.algorithm, "ssh-ed25519");
    assert_eq!(question.offered.fingerprint, fingerprint(&server_key()));
    assert_eq!(question.trusted, None);
    assert_eq!(server.logins(), 0);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_changed_key_gets_no_login_and_names_the_old_one() {
    let server = SshServer::start().await;
    let question = server.question(trusting(other_key())).await.unwrap();
    assert_eq!(question.offered.fingerprint, fingerprint(&server_key()));
    assert_eq!(
        question.trusted.unwrap().fingerprint,
        fingerprint(&other_key())
    );
    assert_eq!(server.logins(), 0);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_key_in_known_hosts_is_trusted() {
    let server = SshServer::start().await;
    let file = KnownHostsFile::listing(server.port, &server_key());
    let host_keys = HostKeys {
        saved: None,
        known_hosts: Some(file.0.clone()),
    };
    assert_eq!(server.question(host_keys).await, None);
    assert_eq!(server.logins(), 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn another_key_in_known_hosts_counts_as_changed() {
    let server = SshServer::start().await;
    let file = KnownHostsFile::listing(server.port, &other_key());
    let host_keys = HostKeys {
        saved: None,
        known_hosts: Some(file.0.clone()),
    };
    let question = server.question(host_keys).await.unwrap();
    assert_eq!(
        question.trusted.unwrap().fingerprint,
        fingerprint(&other_key())
    );
    assert_eq!(server.logins(), 0);
}

#[tokio::test(flavor = "multi_thread")]
async fn known_hosts_cannot_bring_back_a_replaced_key() {
    let server = SshServer::start().await;
    let file = KnownHostsFile::listing(server.port, &server_key());
    let host_keys = HostKeys {
        known_hosts: Some(file.0.clone()),
        ..trusting(other_key())
    };
    assert!(server.question(host_keys).await.is_some());
    assert_eq!(server.logins(), 0);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_server_with_keys_of_several_types_is_asked_for_the_trusted_one() {
    let ecdsa = PrivateKey::random(
        &mut russh::keys::key::safe_rng(),
        Algorithm::Ecdsa {
            curve: EcdsaCurve::NistP256,
        },
    )
    .unwrap();
    let keys = vec![ecdsa.clone(), server_key()];
    let server = SshServer::with(Behaviour::default(), |config| config.keys = keys).await;
    assert_eq!(server.question(trusting(ecdsa)).await, None);
    assert_eq!(server.question(trusting(server_key())).await, None);
}
