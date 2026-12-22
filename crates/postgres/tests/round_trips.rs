use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;

use db_core::{Adapter, ConnectConfig, DatabaseDialect, Session, SslMode};
use db_postgres::PostgresAdapter;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

/// Well above the pause between two writes of one burst on the loopback interface.
const QUIET: Duration = Duration::from_millis(50);

fn var(name: &str, default: &str) -> String {
    std::env::var(format!("TEST_PG_{name}")).unwrap_or_else(|_| default.into())
}

/// Sits between the driver and the server, and holds back what one side sends until it pauses. So
/// queries sent without waiting for each other's answers arrive as one round trip.
#[derive(Default)]
struct Relay {
    connections: AtomicUsize,
    round_trips: AtomicUsize,
    /// Ends the connection at the next request, as a server does that dropped an idle one.
    cut: AtomicBool,
}

impl Relay {
    async fn start() -> (Arc<Self>, u16) {
        let relay = Arc::new(Self::default());
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let accepting = relay.clone();
        tokio::spawn(async move {
            while let Ok((client, _)) = listener.accept().await {
                accepting.connections.fetch_add(1, Ordering::SeqCst);
                tokio::spawn(accepting.clone().carry(client));
            }
        });
        (relay, port)
    }

    async fn carry(self: Arc<Self>, mut client: TcpStream) {
        let port: u16 = var("PORT", "5433").parse().expect("TEST_PG_PORT");
        let mut server = TcpStream::connect((var("HOST", "127.0.0.1"), port))
            .await
            .expect("local Postgres (bun run db:up)");
        let mut answered = true;
        loop {
            let (mut from_client, mut from_server) = ([0; 1], [0; 1]);
            tokio::select! {
                read = client.peek(&mut from_client) => {
                    let Some(burst) = burst(read, &mut client).await else { return };
                    if self.cut.swap(false, Ordering::SeqCst) {
                        return;
                    }
                    if std::mem::take(&mut answered) {
                        self.round_trips.fetch_add(1, Ordering::SeqCst);
                    }
                    server.write_all(&burst).await.unwrap();
                }
                read = server.peek(&mut from_server) => {
                    let Some(burst) = burst(read, &mut server).await else { return };
                    answered = true;
                    if client.write_all(&burst).await.is_err() {
                        return;
                    }
                }
            }
        }
    }

    fn take_round_trips(&self) -> usize {
        self.round_trips.swap(0, Ordering::SeqCst)
    }
}

/// `None` once the peer has closed the connection.
async fn burst(peeked: std::io::Result<usize>, stream: &mut TcpStream) -> Option<Vec<u8>> {
    if peeked.ok()? == 0 {
        return None;
    }
    let mut burst = Vec::new();
    while let Ok(read) = tokio::time::timeout(QUIET, stream.read_buf(&mut burst)).await {
        if read.ok()? == 0 {
            break;
        }
    }
    Some(burst)
}

async fn session_through_relay() -> (Arc<Relay>, Box<dyn Session>) {
    let (relay, port) = Relay::start().await;
    let session = PostgresAdapter
        .connect(&ConnectConfig {
            dialect: DatabaseDialect::PostgreSQL,
            host: "127.0.0.1".into(),
            port,
            database: var("DB", "postgres"),
            user: var("USER", "postgres"),
            password: var("PASSWORD", "postgres"),
            ssl_mode: SslMode::Disabled,
            pool_size: 4,
            params: Default::default(),
        })
        .await
        .unwrap();
    let results = session.execute("SELECT 1", None).await.unwrap();
    assert_eq!(results[0].error, None);
    relay.take_round_trips();
    (relay, session)
}

#[tokio::test]
#[ignore = "requires local Postgres (bun run db:up / TEST_PG=1)"]
async fn reading_the_schema_takes_three_round_trips_on_one_connection() {
    let (relay, session) = session_through_relay().await;
    session.schema_fingerprint().await.unwrap();
    assert_eq!(relay.take_round_trips(), 1, "fingerprint");
    session.introspect().await.unwrap();
    assert_eq!(relay.take_round_trips(), 2, "introspection");
    assert_eq!(relay.connections.load(Ordering::SeqCst), 1);
}

#[tokio::test]
#[ignore = "requires local Postgres (bun run db:up / TEST_PG=1)"]
async fn a_connection_lost_while_idle_does_not_cost_the_schema() {
    let (relay, session) = session_through_relay().await;
    let before = session.introspect().await.unwrap();
    relay.cut.store(true, Ordering::SeqCst);
    let after = session.introspect().await.unwrap();
    assert_eq!(after.tables.len(), before.tables.len());
    assert_eq!(after.version, before.version);
    assert_eq!(after.server_version_num, before.server_version_num);
    assert_eq!(relay.connections.load(Ordering::SeqCst), 2);
}
