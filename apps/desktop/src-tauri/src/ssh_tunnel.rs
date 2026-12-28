use std::net::{TcpStream, ToSocketAddrs};
use std::path::Path;
use std::time::Duration;

use db_core::{SshHostKeyQuestion, SshTunnelAuth, SshTunnelConfig};
use ssh2::Session;
use tokio::net::TcpListener;
use tokio::sync::oneshot;

mod forward;
mod host_key;

use forward::Forwarder;
pub use host_key::{HostKey, HostKeys};

struct Limits {
    connect: Duration,
    handshake: Duration,
    authenticate: Duration,
}

const LIMITS: Limits = Limits {
    connect: Duration::from_secs(10),
    handshake: Duration::from_secs(15),
    // Some servers hold the answer until the user approves the login on a phone.
    authenticate: Duration::from_secs(90),
};

#[derive(Debug)]
pub enum OpenError {
    Failed(String),
    /// The server's key is new or changed. The login was not sent.
    HostKey {
        question: Box<SshHostKeyQuestion>,
        offered: HostKey,
    },
}

impl From<String> for OpenError {
    fn from(message: String) -> Self {
        Self::Failed(message)
    }
}

/// Dropping it stops new connections; the ones already open keep working until they close.
pub struct SshTunnel {
    local_port: u16,
    _open: oneshot::Sender<()>,
}

impl SshTunnel {
    pub fn local_port(&self) -> u16 {
        self.local_port
    }

    pub async fn open(
        ssh: &SshTunnelConfig,
        host_keys: HostKeys,
        dest_host: &str,
        dest_port: u16,
    ) -> Result<Self, OpenError> {
        Self::open_within(LIMITS, ssh, host_keys, dest_host, dest_port).await
    }

    async fn open_within(
        limits: Limits,
        ssh: &SshTunnelConfig,
        host_keys: HostKeys,
        dest_host: &str,
        dest_port: u16,
    ) -> Result<Self, OpenError> {
        let ssh = ssh.clone();
        let (session, socket) =
            tokio::task::spawn_blocking(move || log_in(&ssh, &host_keys, &limits))
                .await
                .map_err(|e| format!("SSH tunnel task failed: {e}"))??;

        let listener = TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(|e| format!("SSH tunnel bind failed: {e}"))?;
        let local_port = listener
            .local_addr()
            .map_err(|e| format!("SSH tunnel address failed: {e}"))?
            .port();
        let (open, dropped) = oneshot::channel();
        let forwarder = Forwarder::new(
            session,
            socket,
            listener,
            (dest_host.to_string(), dest_port),
            dropped,
        )
        .map_err(|e| format!("SSH session failed: {e}"))?;
        tokio::spawn(forwarder.run());

        Ok(Self {
            local_port,
            _open: open,
        })
    }
}

fn log_in(
    ssh: &SshTunnelConfig,
    host_keys: &HostKeys,
    limits: &Limits,
) -> Result<(Session, TcpStream), OpenError> {
    let socket = connect(&ssh.host, ssh.port, limits.connect)
        .map_err(|e| format!("SSH connect failed: {e}"))?;
    let shared = socket
        .try_clone()
        .map_err(|e| format!("SSH session failed: {e}"))?;
    let mut session = Session::new().map_err(|e| format!("SSH session failed: {e}"))?;
    session.set_tcp_stream(socket);
    session.set_timeout(limits.handshake.as_millis() as u32);
    let trusted = host_keys.for_server(&session, &ssh.host, ssh.port);
    host_key::prefer_trusted(&session, &trusted).map_err(|e| format!("SSH session failed: {e}"))?;
    session
        .handshake()
        .map_err(|e| format!("SSH handshake failed: {e}"))?;
    let offered = host_key::offered_key(&session)
        .ok_or_else(|| "The SSH server did not identify itself".to_string())?;
    if let Some(question) = host_key::question(&ssh.host, ssh.port, &offered, &trusted) {
        return Err(OpenError::HostKey {
            question: Box::new(question),
            offered,
        });
    }
    session.set_timeout(limits.authenticate.as_millis() as u32);
    authenticate(&session, ssh)?;
    Ok((session, shared))
}

fn connect(host: &str, port: u16, limit: Duration) -> std::io::Result<TcpStream> {
    let mut last_error = None;
    for address in (host, port).to_socket_addrs()? {
        match TcpStream::connect_timeout(&address, limit) {
            Ok(socket) => return Ok(socket),
            Err(error) => last_error = Some(error),
        }
    }
    Err(last_error.unwrap_or_else(|| std::io::ErrorKind::NotFound.into()))
}

fn authenticate(session: &Session, ssh: &SshTunnelConfig) -> Result<(), String> {
    match &ssh.auth {
        SshTunnelAuth::Password { password } => session
            .userauth_password(&ssh.user, password)
            .map_err(|e| format!("SSH password auth failed: {e}"))?,
        SshTunnelAuth::PrivateKey { path, passphrase } => session
            .userauth_pubkey_file(&ssh.user, None, Path::new(path), passphrase.as_deref())
            .map_err(|e| format!("SSH key auth failed: {e}"))?,
    }
    if !session.authenticated() {
        return Err("SSH authentication failed".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests;
