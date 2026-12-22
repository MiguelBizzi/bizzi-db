const SHARED_POOLER_SUFFIX: &str = ".pooler.supabase.com";

const TRANSACTION_POOLER: &str = "Use port 5432. The shared pooler's transaction mode (6543) does not support prepared statements.";
const POOLER_USER: &str =
    "The shared pooler needs the project ref in the username, such as postgres.abcdefghijkl.";
const IPV6_HINT: &str = "This host may only be reachable over IPv6. If your network has no IPv6, use the session pooler string from Connect in your Supabase dashboard.";

const TIMED_OUT: &str = "The server did not answer within 15 seconds.";
/// How tokio-postgres words a refused port, a failed DNS lookup and an OS connect timeout. It words
/// an answer from the server as `db error`, and the pool drops the SQLSTATE.
const UNREACHED: &str = "error connecting to server";

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Endpoint {
    Direct,
    SharedPooler,
    Other,
}

pub(crate) fn classify(host: &str) -> Endpoint {
    let host = host.to_lowercase();
    if host.ends_with(SHARED_POOLER_SUFFIX) {
        Endpoint::SharedPooler
    } else if host.starts_with("db.") && host.ends_with(".supabase.co") {
        Endpoint::Direct
    } else {
        Endpoint::Other
    }
}

/// Mirrors `endpointIssue` in `packages/database/src/supabase.ts`: a saved profile never went
/// through the form's checks.
pub(crate) fn check(host: &str, port: u16, user: &str) -> Result<(), String> {
    if classify(host) != Endpoint::SharedPooler {
        return Ok(());
    }
    if port == 6543 {
        return Err(TRANSACTION_POOLER.into());
    }
    if !user.contains('.') {
        return Err(POOLER_USER.into());
    }
    Ok(())
}

pub(crate) fn never_reached(message: &str) -> bool {
    message.ends_with(UNREACHED)
}

/// An answer from the server, such as a wrong password, proves the host is reachable.
pub(crate) fn with_hint(host: &str, message: String) -> String {
    if never_reached(&message) {
        on_direct_host(host, message)
    } else {
        message
    }
}

pub(crate) fn timed_out(host: &str) -> String {
    on_direct_host(host, TIMED_OUT.into())
}

/// The webview matches the hint as a suffix to translate it, leaving the text before it alone.
fn on_direct_host(host: &str, message: String) -> String {
    if classify(host) != Endpoint::Direct {
        return message;
    }
    let stop = if message.ends_with('.') { "" } else { "." };
    format!("{message}{stop} {IPV6_HINT}")
}

#[cfg(test)]
mod tests {
    use super::{check, classify, timed_out, with_hint, Endpoint};

    const POOLER: &str = "aws-0-eu-west-1.pooler.supabase.com";
    const TRANSACTION: &str = "Use port 5432. The shared pooler's transaction mode (6543) does not support prepared statements.";
    const POOLER_USER: &str =
        "The shared pooler needs the project ref in the username, such as postgres.abcdefghijkl.";
    const IPV6: &str = "This host may only be reachable over IPv6. If your network has no IPv6, use the session pooler string from Connect in your Supabase dashboard.";

    #[test]
    fn classify_reads_the_host_whatever_its_case() {
        let cases = [
            ("db.abc.supabase.co", Endpoint::Direct),
            ("DB.ABC.SUPABASE.CO", Endpoint::Direct),
            (POOLER, Endpoint::SharedPooler),
            (
                "AWS-0-EU-WEST-1.POOLER.SUPABASE.COM",
                Endpoint::SharedPooler,
            ),
            ("127.0.0.1", Endpoint::Other),
            ("pooler.supabase.com.evil.com", Endpoint::Other),
            ("db.abc.supabase.co.evil.com", Endpoint::Other),
        ];
        for (host, expected) in cases {
            assert_eq!(classify(host), expected, "{host}");
        }
    }

    #[test]
    fn the_shared_pooler_refuses_transaction_mode() {
        assert_eq!(
            check(POOLER, 6543, "postgres.abc"),
            Err(TRANSACTION.to_string())
        );
        assert_eq!(
            check(&POOLER.to_uppercase(), 6543, "postgres.abc"),
            Err(TRANSACTION.to_string())
        );
    }

    #[test]
    fn the_shared_pooler_needs_the_project_ref_in_the_user() {
        assert_eq!(
            check(POOLER, 5432, "postgres"),
            Err(POOLER_USER.to_string())
        );
        assert_eq!(check(POOLER, 5432, "postgres.abc"), Ok(()));
        assert_eq!(check(POOLER, 5432, "limited.abc"), Ok(()));
    }

    #[test]
    fn other_hosts_keep_any_port_and_user() {
        for (host, port) in [
            ("db.abc.supabase.co", 6543),
            ("127.0.0.1", 54322),
            ("pooler.supabase.com.evil.com", 6543),
        ] {
            assert_eq!(check(host, port, "postgres"), Ok(()), "{host}:{port}");
        }
    }

    const DIRECT: &str = "db.abc.supabase.co";
    const UNREACHED: &str =
        "Error occurred while creating a new object: error connecting to server";

    #[test]
    fn a_direct_host_that_was_never_reached_mentions_ipv6() {
        // Refused, a failed DNS lookup and an OS connect timeout all read the same.
        assert_eq!(
            with_hint(DIRECT, UNREACHED.into()),
            format!("{UNREACHED}. {IPV6}")
        );
    }

    #[test]
    fn an_answer_from_the_server_keeps_its_message() {
        let answers = [
            // A wrong password or an unknown database, as the pool reports them.
            "Error occurred while creating a new object: db error",
            "password authentication failed for user \"postgres\"",
            "database \"nope\" does not exist",
            "Error occurred while creating a new object: authentication error",
            "Error occurred while creating a new object: error performing TLS handshake",
            "Error occurred while creating a new object: error communicating with the server",
            "Error occurred while creating a new object: connection closed",
            "empty result",
        ];
        for message in answers {
            assert_eq!(with_hint(DIRECT, message.into()), message);
        }
    }

    #[test]
    fn a_timeout_mentions_ipv6_on_a_direct_host_only() {
        let timeout = "The server did not answer within 15 seconds.";
        assert_eq!(timed_out(DIRECT), format!("{timeout} {IPV6}"));
        assert_eq!(timed_out("127.0.0.1"), timeout);
    }

    #[test]
    fn other_hosts_keep_the_driver_message() {
        for host in [POOLER, "127.0.0.1"] {
            assert_eq!(with_hint(host, UNREACHED.into()), UNREACHED, "{host}");
        }
    }
}
