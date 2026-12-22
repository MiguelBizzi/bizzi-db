#![cfg(unix)]

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;

use db_core::{Adapter, ConnectConfig, DatabaseDialect, SslMode};
use db_mysql::MysqlAdapter;
use tokio::io::{copy_bidirectional, AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream, UnixListener};

struct SocketFile(PathBuf);

impl Drop for SocketFile {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

fn server_address() -> (String, u16) {
    let host = std::env::var("TEST_MYSQL_HOST").unwrap_or_else(|_| "127.0.0.1".into());
    let port = std::env::var("TEST_MYSQL_PORT")
        .ok()
        .and_then(|value| value.parse().ok())
        .unwrap_or(3307);
    (host, port)
}

fn config(host: &str, port: u16) -> ConnectConfig {
    ConnectConfig {
        dialect: DatabaseDialect::MySQL,
        host: host.into(),
        port,
        database: std::env::var("TEST_MYSQL_DB").unwrap_or_else(|_| "shop".into()),
        user: std::env::var("TEST_MYSQL_USER").unwrap_or_else(|_| "root".into()),
        password: std::env::var("TEST_MYSQL_PASSWORD").unwrap_or_else(|_| "mysql".into()),
        // The relay rewrites server packets, which it can only do in plain text.
        ssl_mode: SslMode::Disabled,
        pool_size: 2,
        params: Default::default(),
    }
}

async fn reported_socket_path(cfg: &ConnectConfig) -> String {
    let session = MysqlAdapter
        .connect(cfg)
        .await
        .expect("connect to local MySQL (bun run db:up)");
    let results = session
        .execute("SELECT @@socket AS path", None)
        .await
        .expect("read @@socket");
    results[0].rows.as_ref().expect("rows")[0]["path"]
        .as_str()
        .expect("socket path")
        .to_owned()
}

/// Same length as the path it replaces, so MySQL packet lengths stay valid.
fn local_path_of_length(length: usize) -> PathBuf {
    let prefix = "/tmp/";
    let unique = uuid::Uuid::new_v4().simple().to_string();
    let name = length
        .checked_sub(prefix.len())
        .and_then(|name_length| unique.get(..name_length))
        .expect("@@socket length supported by this test");
    Path::new(prefix).join(name)
}

/// Relays to the real server, changing only the socket path it reports.
async fn relay(client: TcpStream, server: TcpStream, reported: String, replacement: String) {
    let (mut client_read, mut client_write) = client.into_split();
    let (mut server_read, mut server_write) = server.into_split();
    tokio::spawn(async move {
        let _ = tokio::io::copy(&mut client_read, &mut server_write).await;
    });
    let mut buffer = vec![0; 64 * 1024];
    while let Ok(read) = server_read.read(&mut buffer).await {
        if read == 0 {
            break;
        }
        let chunk = &mut buffer[..read];
        if let Some(at) = chunk
            .windows(reported.len())
            .position(|window| window == reported.as_bytes())
        {
            chunk[at..at + reported.len()].copy_from_slice(replacement.as_bytes());
        }
        if client_write.write_all(chunk).await.is_err() {
            break;
        }
    }
}

#[tokio::test]
#[ignore = "requires local MySQL (bun run db:up / TEST_MYSQL=1)"]
async fn a_local_socket_at_the_reported_path_is_never_used() {
    let (host, port) = server_address();
    let reported = reported_socket_path(&config(&host, port)).await;

    let socket = SocketFile(local_path_of_length(reported.len()));
    let local_server = UnixListener::bind(&socket.0).expect("bind local socket");
    let local_connections = Arc::new(AtomicUsize::new(0));
    let accepted = local_connections.clone();
    let upstream = (host.clone(), port);
    tokio::spawn(async move {
        while let Ok((mut client, _)) = local_server.accept().await {
            accepted.fetch_add(1, Ordering::SeqCst);
            let upstream = upstream.clone();
            tokio::spawn(async move {
                let mut server = TcpStream::connect(upstream).await.expect("reach MySQL");
                let _ = copy_bidirectional(&mut client, &mut server).await;
            });
        }
    });

    let remote_server = TcpListener::bind("127.0.0.1:0").await.expect("bind relay");
    let relay_port = remote_server.local_addr().unwrap().port();
    let replacement = socket.0.to_str().unwrap().to_owned();
    let upstream = (host, port);
    tokio::spawn(async move {
        while let Ok((client, _)) = remote_server.accept().await {
            let server = TcpStream::connect(upstream.clone())
                .await
                .expect("reach MySQL");
            tokio::spawn(relay(client, server, reported.clone(), replacement.clone()));
        }
    });

    let cfg = config("127.0.0.1", relay_port);
    let seen_by_client = reported_socket_path(&cfg).await;
    MysqlAdapter
        .test_connection(&cfg)
        .await
        .expect("test connection through the relay");

    assert_eq!(
        local_connections.load(Ordering::SeqCst),
        0,
        "the driver left the configured host for the local socket"
    );
    assert_eq!(Path::new(&seen_by_client), socket.0);
}
