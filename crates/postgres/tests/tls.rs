//! Verification against a local TLS listener. The certificates are made by the `openssl` command
//! for each run, so none is committed to expire.

use std::io::{Read, Write};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::Command;

use db_core::{ConnectConfig, DatabaseDialect, SslMode};
use db_postgres::PostgresAdapter;
use native_tls::{Identity, TlsAcceptor};

const REACHED: &str = "FATAL 28000: reached after the handshake";

struct Certificates {
    dir: PathBuf,
    root: Vec<u8>,
    server: Identity,
}

impl Drop for Certificates {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

fn openssl(dir: &Path, args: &[&str]) {
    let output = Command::new("openssl")
        .args(args)
        .current_dir(dir)
        .output()
        .expect("these tests need the openssl command on PATH");
    assert!(
        output.status.success(),
        "openssl {args:?}: {}",
        String::from_utf8_lossy(&output.stderr)
    );
}

/// macOS refuses a server certificate without a SAN and the serverAuth usage, or one valid for more
/// than 825 days.
fn certificates(test: &str) -> Certificates {
    let dir = std::env::temp_dir().join(format!("bizzi-tls-{test}-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let request = "[req]\nprompt = no\ndistinguished_name = name\n";
    std::fs::write(
        dir.join("root.cnf"),
        format!(
            "{request}x509_extensions = ca\n[name]\nCN = Bizzi Test Root\n\
             [ca]\nbasicConstraints = critical, CA:TRUE\nkeyUsage = critical, keyCertSign\n\
             subjectKeyIdentifier = hash\n"
        ),
    )
    .unwrap();
    std::fs::write(
        dir.join("server.cnf"),
        format!("{request}[name]\nCN = localhost\n"),
    )
    .unwrap();
    std::fs::write(
        dir.join("server.ext"),
        "basicConstraints = CA:FALSE\nkeyUsage = critical, digitalSignature, keyEncipherment\n\
         extendedKeyUsage = serverAuth\nsubjectAltName = DNS:localhost\n\
         authorityKeyIdentifier = keyid\n",
    )
    .unwrap();
    let key = ["-newkey", "rsa:2048", "-nodes", "-sha256"];
    openssl(
        &dir,
        &[
            &["req", "-x509", "-days", "30", "-config", "root.cnf"][..],
            &key,
            &["-keyout", "root.key", "-out", "root.pem"],
        ]
        .concat(),
    );
    openssl(
        &dir,
        &[
            &["req", "-new", "-config", "server.cnf"][..],
            &key,
            &["-keyout", "server.key", "-out", "server.csr"],
        ]
        .concat(),
    );
    openssl(
        &dir,
        &[
            "x509",
            "-req",
            "-sha256",
            "-days",
            "30",
            "-in",
            "server.csr",
            "-CA",
            "root.pem",
            "-CAkey",
            "root.key",
            "-set_serial",
            "2",
            "-extfile",
            "server.ext",
            "-out",
            "server.pem",
        ],
    );
    let read = |name: &str| std::fs::read(dir.join(name)).unwrap();
    Certificates {
        root: read("root.pem"),
        server: Identity::from_pkcs8(&read("server.pem"), &read("server.key")).unwrap(),
        dir,
    }
}

/// Accepts the SSL request, then refuses the login, so a client that trusts the certificate reads
/// [`REACHED`].
fn serve(identity: Identity) -> u16 {
    let acceptor = TlsAcceptor::new(identity).unwrap();
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    std::thread::spawn(move || {
        for socket in listener.incoming() {
            let mut socket = socket.unwrap();
            let mut ssl_request = [0; 8];
            if socket.read_exact(&mut ssl_request).is_err() || socket.write_all(b"S").is_err() {
                continue;
            }
            let Ok(mut tls) = acceptor.accept(socket) else {
                continue;
            };
            let mut startup = [0; 512];
            if !matches!(tls.read(&mut startup), Ok(read) if read > 0) {
                continue;
            }
            let fields = b"SFATAL\0VFATAL\0C28000\0Mreached after the handshake\0\0";
            let mut reply = vec![b'E'];
            reply.extend((fields.len() as u32 + 4).to_be_bytes());
            reply.extend(fields);
            let _ = tls.write_all(&reply);
        }
    });
    port
}

fn config(host: &str, port: u16, ssl_mode: SslMode) -> ConnectConfig {
    ConnectConfig {
        dialect: DatabaseDialect::PostgreSQL,
        host: host.into(),
        port,
        database: "postgres".into(),
        user: "postgres".into(),
        password: "postgres".into(),
        ssl_mode,
        pool_size: 1,
        params: Default::default(),
    }
}

/// What Test connection and Connect each report.
async fn failures(cfg: &ConnectConfig, roots: &[&[u8]]) -> [String; 2] {
    let test = PostgresAdapter
        .test_connection_with_roots(cfg, roots)
        .await
        .unwrap_err();
    let session = PostgresAdapter
        .connect_with_roots(cfg, roots)
        .await
        .expect("the pool is lazy");
    let connect = session.schema_fingerprint().await.unwrap_err();
    [test.to_string(), connect.to_string()]
}

fn assert_tls_failed(errors: [String; 2]) {
    for error in errors {
        assert!(error.starts_with("The TLS connection failed: "), "{error}");
    }
}

#[tokio::test]
async fn an_extra_root_verifies_a_server_the_system_does_not_trust() {
    let certs = certificates("trusted");
    let cfg = config("localhost", serve(certs.server.clone()), SslMode::Enabled);
    assert_eq!(failures(&cfg, &[&certs.root]).await, [REACHED, REACHED]);
    assert_tls_failed(failures(&cfg, &[]).await);
}

#[tokio::test]
async fn an_extra_root_does_not_excuse_a_wrong_host_name() {
    let certs = certificates("hostname");
    let cfg = config("127.0.0.1", serve(certs.server.clone()), SslMode::Enabled);
    assert_tls_failed(failures(&cfg, &[&certs.root]).await);
}

#[tokio::test]
async fn require_still_accepts_an_untrusted_certificate() {
    let certs = certificates("require");
    let cfg = config("127.0.0.1", serve(certs.server.clone()), SslMode::Require);
    assert_eq!(failures(&cfg, &[]).await, [REACHED, REACHED]);
}

#[tokio::test]
async fn a_root_that_is_not_a_certificate_is_an_error() {
    let cfg = config("localhost", 1, SslMode::Enabled);
    let error = PostgresAdapter
        .connect_with_roots(&cfg, &[b"not a certificate"])
        .await
        .err()
        .expect("refused");
    assert!(
        error
            .to_string()
            .starts_with("Could not read a trusted root certificate: "),
        "{error}"
    );
}
