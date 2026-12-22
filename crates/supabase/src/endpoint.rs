const SHARED_POOLER_SUFFIX: &str = ".pooler.supabase.com";

const TRANSACTION_POOLER: &str = "Use port 5432. The shared pooler's transaction mode (6543) does not support prepared statements.";
const POOLER_USER: &str =
    "The shared pooler needs the project ref in the username, such as postgres.abcdefghijkl.";
const IPV6_HINT: &str = "This host may only be reachable over IPv6. If your network has no IPv6, use the session pooler string from Connect in your Supabase dashboard.";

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

/// The webview matches the hint as a suffix to translate it, leaving the driver's text alone.
pub(crate) fn with_hint(host: &str, message: String) -> String {
    if classify(host) != Endpoint::Direct {
        return message;
    }
    let stop = if message.ends_with('.') { "" } else { "." };
    format!("{message}{stop} {IPV6_HINT}")
}

#[cfg(test)]
mod tests {
    use super::{check, classify, with_hint, Endpoint};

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

    #[test]
    fn a_direct_host_failure_mentions_ipv6() {
        assert_eq!(
            with_hint("db.abc.supabase.co", "no route to host".into()),
            format!("no route to host. {IPV6}")
        );
        assert_eq!(
            with_hint("db.abc.supabase.co", "Not found.".into()),
            format!("Not found. {IPV6}")
        );
    }

    #[test]
    fn other_hosts_keep_the_driver_message() {
        for host in [POOLER, "127.0.0.1"] {
            assert_eq!(with_hint(host, "refused".into()), "refused", "{host}");
        }
    }
}
