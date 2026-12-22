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

/// `text` cut to `limit` characters, or no value when it has a quoted literal beside a word that
/// suggests a secret: a running statement and `ALTER ROLE ... PASSWORD` keep their literals.
pub(super) fn safe_text(text: &str, limit: usize) -> String {
    format!(
        "CASE WHEN {text} = '<insufficient privilege>' OR ({text} ~ '(''|\\$\\w*\\$)' \
         AND {text} ~* '(passw|secret|token|bearer|api_?key|authorization)') \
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
