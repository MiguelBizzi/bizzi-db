//! Words why a session could not open its first connection. The pool wraps the driver error, and
//! the driver prints a server's refusal as just `db error`, keeping the reason in its source.

use std::error::Error;

use db_core::AdapterError;

/// The webview translates the text before `: {cause}`; see `rustMessages.ts`.
pub(crate) fn connect_failure(error: &tokio_postgres::Error) -> AdapterError {
    if let Some(db) = error.as_db_error() {
        return server_failure(db.severity(), db.code().code(), db.message());
    }
    driver_failure(&error.to_string(), error.source().map(ToString::to_string))
}

/// True for a refused port, a failed DNS lookup and an OS connect timeout, where no server answered.
pub fn never_reached(message: &str) -> bool {
    message.starts_with("Could not reach the server: ")
}

fn server_failure(severity: &str, code: &str, message: &str) -> AdapterError {
    AdapterError::msg(format!("{severity} {code}: {message}"))
}

/// `kind` is the driver's own text, the only public way to tell its error kinds apart.
fn driver_failure(kind: &str, cause: Option<String>) -> AdapterError {
    let Some(cause) = cause else {
        return AdapterError::msg(kind);
    };
    match kind {
        "error connecting to server" => {
            AdapterError::msg(format!("Could not reach the server: {cause}"))
        }
        "error performing TLS handshake" => {
            AdapterError::msg(format!("The TLS connection failed: {cause}"))
        }
        _ => AdapterError::msg(format!("{kind}: {cause}")),
    }
}

#[cfg(test)]
mod tests {
    use super::{driver_failure, never_reached, server_failure};

    #[test]
    fn a_server_error_keeps_its_message_and_sqlstate() {
        for (code, message) in [
            (
                "28P01",
                "password authentication failed for user \"postgres\"",
            ),
            ("28000", "role \"nobody\" does not exist"),
            ("3D000", "database \"nope\" does not exist"),
            ("53300", "sorry, too many clients already"),
        ] {
            assert_eq!(
                server_failure("FATAL", code, message).to_string(),
                format!("FATAL {code}: {message}")
            );
        }
    }

    #[test]
    fn a_driver_error_names_its_cause() {
        let cases = [
            (
                "error connecting to server",
                "failed to lookup address information",
                "Could not reach the server: failed to lookup address information",
            ),
            (
                "error connecting to server",
                "Operation timed out (os error 60)",
                "Could not reach the server: Operation timed out (os error 60)",
            ),
            (
                "error performing TLS handshake",
                "server does not support TLS",
                "The TLS connection failed: server does not support TLS",
            ),
            (
                "error communicating with the server",
                "Connection reset by peer",
                "error communicating with the server: Connection reset by peer",
            ),
        ];
        for (kind, cause, expected) in cases {
            assert_eq!(
                driver_failure(kind, Some(cause.into())).to_string(),
                expected
            );
        }
        assert_eq!(
            driver_failure("connection closed", None).to_string(),
            "connection closed"
        );
    }

    #[test]
    fn only_an_unreached_server_counts_as_never_reached() {
        assert!(never_reached(
            "Could not reach the server: Connection refused"
        ));
        for answered in [
            "FATAL 28P01: password authentication failed for user \"postgres\"",
            "The TLS connection failed: server does not support TLS",
            "error communicating with the server: Connection reset by peer",
        ] {
            assert!(!never_reached(answered), "{answered}");
        }
    }
}
