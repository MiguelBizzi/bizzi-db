use std::fmt::Display;

use db_core::{AdapterError, SslMode};
use native_tls::{Certificate, TlsConnector};
use postgres_native_tls::MakeTlsConnector;

/// `extra_roots_pem` is trusted in addition to the system's roots, never instead of them.
pub(crate) fn tls_connector(
    ssl_mode: SslMode,
    extra_roots_pem: &[&[u8]],
) -> Result<MakeTlsConnector, AdapterError> {
    let mut builder = TlsConnector::builder();
    if ssl_mode.danger_accept_invalid_certs() {
        builder.danger_accept_invalid_certs(true);
        builder.danger_accept_invalid_hostnames(true);
    }
    for pem in extra_roots_pem {
        let root = Certificate::from_pem(pem).map_err(unreadable_root)?;
        builder.add_root_certificate(root);
    }
    let connector = builder
        .build()
        .map_err(|e| AdapterError::msg(e.to_string()))?;
    Ok(MakeTlsConnector::new(connector))
}

pub(crate) fn unreadable_root(e: impl Display) -> AdapterError {
    AdapterError::msg(format!("Could not read a trusted root certificate: {e}"))
}
