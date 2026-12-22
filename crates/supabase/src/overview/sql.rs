//! Fragments shared by the section statements.

use crate::catalog::MANAGED_SCHEMAS;

/// ISO 8601 to the second, whatever the session's `DateStyle`.
pub(super) fn iso(timestamp: &str) -> String {
    format!("to_json(date_trunc('second', {timestamp}))#>>'{{}}'")
}

/// Seconds since 1970, for a metric.
pub(super) fn epoch(timestamp: &str) -> String {
    format!("floor(extract(epoch FROM {timestamp}))::bigint")
}

/// `expression` where `available`, or no value.
pub(super) fn when(available: bool, expression: &str) -> &str {
    if available {
        expression
    } else {
        "NULL"
    }
}

/// 1 when row security limits what the role sees of any of `tables`.
pub(super) fn restricted(tables: &[&str]) -> String {
    let active = tables
        .iter()
        .map(|table| format!("row_security_active('{table}')"))
        .collect::<Vec<_>>()
        .join(" OR ");
    format!("({active})::int")
}

/// Words beside which a literal is likely a secret, and the shapes of keys that need no word.
pub(super) const SECRET_PATTERN: &str = "(passw|pwd|secret|token|bearer|api_?key|authorization\
|crypt|pgp_|hmac|dblink|eyj[a-z0-9_-]{8}|\\m[a-z]{2}_(live|test)_)";

/// `text` cut to `limit` characters, or no value when it has a quoted literal beside a word that
/// suggests a secret: `ALTER ROLE ... PASSWORD` and some others keep their literals.
pub(super) fn safe_text(text: &str, limit: usize) -> String {
    format!(
        "CASE WHEN {text} = '<insufficient privilege>' OR ({text} ~ '(''|\\$\\w*\\$)' \
         AND {text} ~* '{SECRET_PATTERN}') \
         THEN NULL ELSE left({text}, {limit}) END"
    )
}

/// For `NOT IN`: the schemas whose objects the user cannot change.
pub(super) fn foreign_schemas() -> String {
    ["pg_catalog", "information_schema", "pg_toast"]
        .iter()
        .chain(MANAGED_SCHEMAS)
        .map(|schema| format!("'{schema}'"))
        .collect::<Vec<_>>()
        .join(", ")
}
