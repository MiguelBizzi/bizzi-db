//! Verification against a local TLS listener. The certificates are made by the `openssl` command
//! for each run, so none is committed to expire.

use std::io::{Read, Write};
use std::net::{Shutdown, TcpListener};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::time::Duration;

use db_core::{ConnectConfig, DatabaseDialect, SslMode};
use db_postgres::PostgresAdapter;
use rustls::crypto::ring;
use rustls::pki_types::pem::PemObject;
use rustls::pki_types::{CertificateDer, PrivateKeyDer};
use rustls::{ServerConfig, ServerConnection, StreamOwned};

const REACHED: &str = "FATAL 28000: reached after the handshake";

struct Certificates {
    dir: PathBuf,
    root: Vec<u8>,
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

const REQUEST: &str = "[req]\nprompt = no\ndistinguished_name = name\n";
const KEY: [&str; 4] = ["-newkey", "rsa:2048", "-nodes", "-sha256"];

impl Certificates {
    /// A root, and an intermediate under it that signs the server certificates, as Supabase's does.
    fn new(test: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("bizzi-tls-{test}-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let ca = "basicConstraints = critical, CA:TRUE\nkeyUsage = critical, keyCertSign\n\
                  subjectKeyIdentifier = hash\n";
        write(
            &dir,
            "root.cnf",
            &format!(
                "{REQUEST}x509_extensions = ca\n[name]\nCN = Bizzi Test Root {test}\n[ca]\n{ca}"
            ),
        );
        write(&dir, "intermediate.ext", ca);
        openssl(
            &dir,
            &[
                &["req", "-x509", "-days", "3650", "-config", "root.cnf"][..],
                &KEY,
                &["-keyout", "root.key", "-out", "root.pem"],
            ]
            .concat(),
        );
        request(&dir, "intermediate", &format!("Bizzi Test CA {test}"));
        sign(&dir, "intermediate", "root", "3650", "intermediate.ext");
        // No extendedKeyUsage, like the certificate of Supabase's pooler.
        write(
            &dir,
            "server.ext",
            "basicConstraints = CA:FALSE\nsubjectAltName = DNS:localhost\n\
             authorityKeyIdentifier = keyid\n",
        );
        request(&dir, "server", "localhost");
        let root = std::fs::read(dir.join("root.pem")).unwrap();
        Certificates { dir, root }
    }

    /// Valid for five years, longer than Apple's policy allows.
    fn server(&self) -> ServerConfig {
        sign(&self.dir, "server", "intermediate", "1825", "server.ext");
        self.config()
    }

    fn expired_server(&self) -> ServerConfig {
        write(
            &self.dir,
            "expired.cnf",
            "[ca]\ndefault_ca = issuer\n[issuer]\ndatabase = index.txt\nnew_certs_dir = .\n\
             serial = serial\ndefault_md = sha256\npolicy = any\n[any]\ncommonName = supplied\n",
        );
        write(&self.dir, "index.txt", "");
        write(&self.dir, "serial", "03\n");
        openssl(
            &self.dir,
            &[
                "ca",
                "-batch",
                "-notext",
                "-config",
                "expired.cnf",
                "-startdate",
                "20200101000000Z",
                "-enddate",
                "20210101000000Z",
                "-cert",
                "intermediate.pem",
                "-keyfile",
                "intermediate.key",
                "-extfile",
                "server.ext",
                "-in",
                "server.csr",
                "-out",
                "server.pem",
            ],
        );
        self.config()
    }

    /// The server sends its certificate and the intermediate, never the root.
    fn config(&self) -> ServerConfig {
        let certificate = |name| CertificateDer::from_pem_file(self.dir.join(name)).unwrap();
        let chain = vec![certificate("server.pem"), certificate("intermediate.pem")];
        let key = PrivateKeyDer::from_pem_file(self.dir.join("server.key")).unwrap();
        ServerConfig::builder_with_provider(Arc::new(ring::default_provider()))
            .with_safe_default_protocol_versions()
            .unwrap()
            .with_no_client_auth()
            .with_single_cert(chain, key)
            .unwrap()
    }
}

fn write(dir: &Path, name: &str, contents: &str) {
    std::fs::write(dir.join(name), contents).unwrap();
}

fn request(dir: &Path, name: &str, common_name: &str) {
    let config = format!("{name}.cnf");
    write(
        dir,
        &config,
        &format!("{REQUEST}[name]\nCN = {common_name}\n"),
    );
    let (key, csr) = (format!("{name}.key"), format!("{name}.csr"));
    openssl(
        dir,
        &[
            &["req", "-new", "-config", &config][..],
            &KEY,
            &["-keyout", &key, "-out", &csr],
        ]
        .concat(),
    );
}

fn sign(dir: &Path, name: &str, issuer: &str, days: &str, extensions: &str) {
    openssl(
        dir,
        &[
            "x509",
            "-req",
            "-sha256",
            "-days",
            days,
            "-in",
            &format!("{name}.csr"),
            "-CA",
            &format!("{issuer}.pem"),
            "-CAkey",
            &format!("{issuer}.key"),
            "-set_serial",
            "2",
            "-extfile",
            extensions,
            "-out",
            &format!("{name}.pem"),
        ],
    );
}

/// Accepts the SSL request, then refuses the login, so a client that trusts the certificate reads
/// [`REACHED`].
fn serve(server: ServerConfig) -> u16 {
    let server = Arc::new(server);
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    std::thread::spawn(move || {
        for socket in listener.incoming() {
            let mut socket = socket.unwrap();
            let limit = Some(Duration::from_secs(5));
            socket.set_read_timeout(limit).unwrap();
            socket.set_write_timeout(limit).unwrap();
            let mut ssl_request = [0; 8];
            if socket.read_exact(&mut ssl_request).is_err() || socket.write_all(b"S").is_err() {
                continue;
            }
            let mut tls = StreamOwned::new(ServerConnection::new(server.clone()).unwrap(), socket);
            let mut startup = [0; 512];
            if !matches!(tls.read(&mut startup), Ok(read) if read > 0) {
                continue;
            }
            let fields = b"SFATAL\0VFATAL\0C28000\0Mreached after the handshake\0\0";
            let mut reply = vec![b'E'];
            reply.extend((fields.len() as u32 + 4).to_be_bytes());
            reply.extend(fields);
            if tls.write_all(&reply).is_err() {
                continue;
            }
            // Windows discards a reply still in flight when the socket closes with data unread.
            let _ = tls.sock.shutdown(Shutdown::Write);
            let _ = std::io::copy(&mut tls.sock, &mut std::io::sink());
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

fn assert_tls_failed(errors: [String; 2], reason: &str) {
    for error in errors {
        assert!(error.starts_with("The TLS connection failed: "), "{error}");
        assert!(error.contains(reason), "{error}");
    }
}

#[tokio::test]
async fn an_extra_root_verifies_a_server_the_system_does_not_trust() {
    let certs = Certificates::new("trusted");
    let cfg = config("localhost", serve(certs.server()), SslMode::Enabled);
    assert_eq!(failures(&cfg, &[&certs.root]).await, [REACHED, REACHED]);
    assert_tls_failed(failures(&cfg, &[]).await, "");
}

#[tokio::test]
async fn an_extra_root_does_not_excuse_a_wrong_host_name() {
    let certs = Certificates::new("hostname");
    let cfg = config("127.0.0.1", serve(certs.server()), SslMode::Enabled);
    assert_tls_failed(
        failures(&cfg, &[&certs.root]).await,
        "certificate not valid for name",
    );
}

#[tokio::test]
async fn an_extra_root_does_not_excuse_an_expired_certificate() {
    let certs = Certificates::new("expired");
    let cfg = config("localhost", serve(certs.expired_server()), SslMode::Enabled);
    assert_tls_failed(failures(&cfg, &[&certs.root]).await, "expired");
}

#[tokio::test]
async fn an_extra_root_does_not_vouch_for_another_root() {
    let certs = Certificates::new("signer");
    let other = Certificates::new("other");
    let cfg = config("localhost", serve(other.server()), SslMode::Enabled);
    assert_tls_failed(failures(&cfg, &[&certs.root]).await, "UnknownIssuer");
}

#[tokio::test]
async fn require_still_accepts_an_untrusted_certificate() {
    let certs = Certificates::new("require");
    let other = Certificates::new("require-other");
    let cfg = config("127.0.0.1", serve(other.server()), SslMode::Require);
    for roots in [&[][..], &[certs.root.as_slice()]] {
        assert_eq!(failures(&cfg, roots).await, [REACHED, REACHED]);
    }
}

#[tokio::test]
async fn a_root_that_is_not_a_certificate_is_an_error() {
    let truncated: &[u8] = b"-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n";
    for ssl_mode in [SslMode::Require, SslMode::Enabled] {
        for root in [&b"not a certificate"[..], truncated] {
            let cfg = config("localhost", 1, ssl_mode);
            let error = PostgresAdapter
                .connect_with_roots(&cfg, &[root])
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
    }
}
