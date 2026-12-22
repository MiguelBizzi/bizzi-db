use db_core::{Adapter, AdapterError, ConnectConfig, DatabaseDialect, SslMode};
use db_postgres::PostgresAdapter;
use tokio::io::{AsyncReadExt, AsyncWriteExt};

const SECRET: &str = "s3cret-value-never-shown";

fn config() -> ConnectConfig {
    let var = |name: &str, default: &str| {
        std::env::var(format!("TEST_PG_{name}")).unwrap_or_else(|_| default.into())
    };
    ConnectConfig {
        dialect: DatabaseDialect::PostgreSQL,
        host: var("HOST", "127.0.0.1"),
        port: var("PORT", "5433").parse().expect("TEST_PG_PORT"),
        database: var("DB", "postgres"),
        user: var("USER", "postgres"),
        password: var("PASSWORD", "postgres"),
        ssl_mode: SslMode::Disabled,
        pool_size: 2,
        params: Default::default(),
    }
}

/// What Test connection shows, and what Connect shows when it first reads the schema.
async fn failures(cfg: &ConnectConfig) -> [AdapterError; 3] {
    let session = PostgresAdapter
        .connect(cfg)
        .await
        .expect("the pool is lazy");
    [
        PostgresAdapter.test_connection(cfg).await.unwrap_err(),
        session.schema_fingerprint().await.unwrap_err(),
        session.introspect().await.expect_err("introspect"),
    ]
}

fn assert_no_password(error: &AdapterError) {
    for text in [error.to_string(), format!("{error:?}")] {
        assert!(!text.contains(SECRET), "{text}");
    }
}

#[tokio::test]
async fn a_closed_port_says_the_server_could_not_be_reached() {
    let closed = {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        listener.local_addr().unwrap().port()
    };
    let cfg = ConnectConfig {
        host: "127.0.0.1".into(),
        port: closed,
        password: SECRET.into(),
        ..config()
    };
    for error in failures(&cfg).await {
        let text = error.to_string();
        assert!(
            text.starts_with("Could not reach the server: ") && text.contains("refused"),
            "{text}"
        );
        assert_no_password(&error);
    }
}

#[tokio::test]
async fn a_server_without_tls_says_the_tls_connection_failed() {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(async move {
        while let Ok((mut socket, _)) = listener.accept().await {
            let mut ssl_request = [0; 8];
            socket.read_exact(&mut ssl_request).await.unwrap();
            socket.write_all(b"N").await.unwrap();
        }
    });
    let cfg = ConnectConfig {
        host: "127.0.0.1".into(),
        port,
        password: SECRET.into(),
        ssl_mode: SslMode::Require,
        ..config()
    };
    for error in failures(&cfg).await {
        assert_eq!(
            error.to_string(),
            "The TLS connection failed: server does not support TLS"
        );
        assert_no_password(&error);
    }
}

#[tokio::test]
#[ignore = "requires local Postgres (bun run db:up)"]
async fn a_wrong_password_shows_the_server_message_and_sqlstate() {
    let cfg = ConnectConfig {
        password: SECRET.into(),
        ..config()
    };
    for error in failures(&cfg).await {
        assert_eq!(
            error.to_string(),
            format!(
                "FATAL 28P01: password authentication failed for user \"{}\"",
                cfg.user
            )
        );
        assert_no_password(&error);
    }
}

#[tokio::test]
#[ignore = "requires local Postgres (bun run db:up)"]
async fn an_unknown_database_shows_the_server_message_and_sqlstate() {
    let cfg = ConnectConfig {
        database: "bizzi_no_such_database".into(),
        ..config()
    };
    for error in failures(&cfg).await {
        assert_eq!(
            error.to_string(),
            "FATAL 3D000: database \"bizzi_no_such_database\" does not exist"
        );
    }
}
