//! Finds statements that destroy data or objects, so the app can warn first.
//!
//! This reads tokens, not a grammar. It never blocks anything: unknown syntax
//! is left alone, and code the text only defines or calls is not followed.

use crate::sql::dollar_tag_len;
use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum RiskKind {
    UpdateAll,
    DeleteAll,
    Truncate,
    Drop,
    DestructiveAlter,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatementRisk {
    pub kind: RiskKind,
    pub sql: String,
    /// Last part of the name, unquoted. Only for `Drop`, when it can be read.
    pub object: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SqlFamily {
    Postgres,
    MySql,
    TSql,
}

pub fn statement_risks(statements: &[String], family: SqlFamily) -> Vec<StatementRisk> {
    let mut risks = Vec::new();
    let mut carried = String::new();
    for (index, statement) in statements.iter().enumerate() {
        let text = std::mem::take(&mut carried) + statement;
        let chars: Vec<char> = text.chars().collect();
        let (tokens, closed) = lex(&chars, family);
        // The PostgreSQL splitter ends `E'a\'; b'` too early. The rest of that
        // string is in the next statement and must not be read as SQL.
        if !closed && index + 1 < statements.len() {
            carried = text + ";";
            continue;
        }
        for (piece, sql) in pieces(&tokens, &chars, family) {
            risks.extend(
                piece_risks(piece, family)
                    .into_iter()
                    .map(|(kind, object)| StatementRisk {
                        kind,
                        sql: sql.clone(),
                        object,
                    }),
            );
        }
    }
    risks
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum TokenKind {
    Word,
    QuotedName,
    Literal,
    Symbol,
}

struct Token {
    kind: TokenKind,
    text: String,
    start: usize,
    /// Parentheses around the token. `(` and `)` have the depth outside them.
    depth: usize,
}

/// The tokens, and whether every string, quoted name and comment was closed.
fn lex(chars: &[char], family: SqlFamily) -> (Vec<Token>, bool) {
    let mut tokens = Vec::new();
    let mut closed = true;
    let mut depth = 0usize;
    let mut in_versioned_comment = false;
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        let next = chars.get(i + 1).copied();
        let start = i;

        if c.is_whitespace() {
            i += 1;
            continue;
        }
        if starts_line_comment(&chars[i..], family) {
            while i < chars.len() && chars[i] != '\n' {
                i += 1;
            }
            continue;
        }
        if c == '/' && next == Some('*') {
            // MySQL runs the text inside `/*! ... */` and `/*!50000 ... */`.
            if family == SqlFamily::MySql && chars.get(i + 2) == Some(&'!') {
                in_versioned_comment = true;
                i += 3;
                while chars.get(i).is_some_and(char::is_ascii_digit) {
                    i += 1;
                }
                continue;
            }
            let end = comment_end(chars, i, family != SqlFamily::MySql);
            closed &= end.is_some();
            i = end.unwrap_or(chars.len());
            continue;
        }
        if in_versioned_comment && c == '*' && next == Some('/') {
            in_versioned_comment = false;
            i += 2;
            continue;
        }

        let escape_string =
            family == SqlFamily::Postgres && matches!(c, 'e' | 'E') && next == Some('\'');
        if c == '\'' || escape_string || (c == '"' && family == SqlFamily::MySql) {
            let open = if escape_string { i + 1 } else { i };
            let backslash = escape_string || family == SqlFamily::MySql;
            let end = quoted_end(chars, open, chars[open], backslash);
            closed &= end.is_some();
            i = end.unwrap_or(chars.len());
            tokens.push(Token {
                kind: TokenKind::Literal,
                text: String::new(),
                start,
                depth,
            });
            continue;
        }
        if family == SqlFamily::Postgres {
            if let Some(tag_len) = dollar_tag_len(&chars[i..]) {
                let tag = &chars[i..i + tag_len];
                let body = i + tag_len;
                let end = chars[body..]
                    .windows(tag_len)
                    .position(|window| window == tag)
                    .map(|at| body + at + tag_len);
                closed &= end.is_some();
                i = end.unwrap_or(chars.len());
                tokens.push(Token {
                    kind: TokenKind::Literal,
                    text: String::new(),
                    start,
                    depth,
                });
                continue;
            }
        }
        if let Some(close) = name_quote(c, family) {
            let end = quoted_end(chars, i, close, false);
            closed &= end.is_some();
            i = end.unwrap_or(chars.len());
            let inner = &chars[start + 1..end.map_or(i, |end| end - 1)];
            let doubled: String = [close, close].iter().collect();
            tokens.push(Token {
                kind: TokenKind::QuotedName,
                text: inner
                    .iter()
                    .collect::<String>()
                    .replace(&doubled, &close.to_string()),
                start,
                depth,
            });
            continue;
        }
        if starts_word(c, family) {
            while i < chars.len() && (starts_word(chars[i], family) || chars[i] == '$') {
                i += 1;
            }
            tokens.push(Token {
                kind: TokenKind::Word,
                text: chars[start..i].iter().collect(),
                start,
                depth,
            });
            continue;
        }

        if c == ')' {
            depth = depth.saturating_sub(1);
        }
        tokens.push(Token {
            kind: TokenKind::Symbol,
            text: c.to_string(),
            start,
            depth,
        });
        if c == '(' {
            depth += 1;
        }
        i += 1;
    }
    (tokens, closed)
}

fn starts_line_comment(rest: &[char], family: SqlFamily) -> bool {
    let dashes = rest.starts_with(&['-', '-']);
    match family {
        // MySQL reads `1--1` as a subtraction.
        SqlFamily::MySql => {
            rest[0] == '#' || (dashes && rest.get(2).is_none_or(|c| c.is_whitespace()))
        }
        SqlFamily::Postgres | SqlFamily::TSql => dashes,
    }
}

fn comment_end(chars: &[char], start: usize, nested: bool) -> Option<usize> {
    let mut depth = 1;
    let mut i = start + 2;
    while i + 1 < chars.len() {
        match (chars[i], chars[i + 1]) {
            ('*', '/') => {
                depth -= 1;
                i += 2;
                if depth == 0 {
                    return Some(i);
                }
            }
            ('/', '*') if nested => {
                depth += 1;
                i += 2;
            }
            _ => i += 1,
        }
    }
    None
}

fn quoted_end(chars: &[char], open: usize, close: char, backslash: bool) -> Option<usize> {
    let mut i = open + 1;
    while i < chars.len() {
        if (backslash && chars[i] == '\\')
            || (chars[i] == close && chars.get(i + 1) == Some(&close))
        {
            i += 2;
        } else if chars[i] == close {
            return Some(i + 1);
        } else {
            i += 1;
        }
    }
    None
}

fn name_quote(c: char, family: SqlFamily) -> Option<char> {
    match (c, family) {
        ('`', SqlFamily::MySql) => Some('`'),
        ('[', SqlFamily::TSql) => Some(']'),
        ('"', SqlFamily::Postgres | SqlFamily::TSql) => Some('"'),
        _ => None,
    }
}

/// Digits count because MySQL names may start with one.
fn starts_word(c: char, family: SqlFamily) -> bool {
    c.is_alphanumeric() || c == '_' || (family == SqlFamily::TSql && matches!(c, '@' | '#'))
}

fn is_word(tokens: &[Token], i: usize, words: &[&str]) -> bool {
    tokens.get(i).is_some_and(|token| {
        token.kind == TokenKind::Word && words.iter().any(|w| token.text.eq_ignore_ascii_case(w))
    })
}

fn are_words(tokens: &[Token], i: usize, words: &[&str]) -> bool {
    words
        .iter()
        .enumerate()
        .all(|(offset, word)| is_word(tokens, i + offset, &[word]))
}

fn is_symbol(tokens: &[Token], i: usize, symbol: &str) -> bool {
    tokens
        .get(i)
        .is_some_and(|token| token.kind == TokenKind::Symbol && token.text == symbol)
}

/// Cuts at `;`, with the trimmed text of each piece. A definition stays whole,
/// because its body may hold statements that do not run now.
fn pieces<'a>(
    tokens: &'a [Token],
    chars: &[char],
    family: SqlFamily,
) -> Vec<(&'a [Token], String)> {
    let mut cuts = Vec::new();
    if !is_definition(tokens, 0, family) {
        cuts.extend((0..tokens.len()).filter(|&i| is_symbol(tokens, i, ";")));
    }
    let mut pieces = Vec::with_capacity(cuts.len() + 1);
    let (mut from, mut from_char) = (0, 0);
    for cut in cuts {
        pieces.push((&tokens[from..cut], from_char..tokens[cut].start));
        from = cut + 1;
        from_char = tokens[cut].start + 1;
    }
    pieces.push((&tokens[from..], from_char..chars.len()));
    pieces
        .into_iter()
        .map(|(piece, range)| {
            let text: String = chars[range].iter().collect();
            (piece, text.trim().to_string())
        })
        .collect()
}

/// In T-SQL only a module runs to the end of its batch. Another statement can
/// follow `CREATE TABLE` with no semicolon.
fn is_definition(tokens: &[Token], i: usize, family: SqlFamily) -> bool {
    if family != SqlFamily::TSql {
        return is_word(tokens, i, &["CREATE"]);
    }
    let object = if are_words(tokens, i, &["CREATE", "OR", "ALTER"]) {
        i + 3
    } else if is_word(tokens, i, &["CREATE", "ALTER"]) {
        i + 1
    } else {
        return false;
    };
    is_word(
        tokens,
        object,
        &["PROCEDURE", "PROC", "FUNCTION", "VIEW", "TRIGGER"],
    )
}

type Risk = (RiskKind, Option<String>);

fn piece_risks(tokens: &[Token], family: SqlFamily) -> Vec<Risk> {
    match family {
        SqlFamily::TSql => batch_risks(tokens),
        SqlFamily::Postgres | SqlFamily::MySql => single_statement_risks(tokens, family),
    }
}

fn single_statement_risks(tokens: &[Token], family: SqlFamily) -> Vec<Risk> {
    if is_definition(tokens, 0, family) {
        return Vec::new();
    }
    let Some(start) = executed_start(tokens) else {
        return Vec::new();
    };
    let mut risks = object_risks(tokens, start, family);
    for i in start..tokens.len() {
        let nested = i != start;
        if nested && !is_symbol(tokens, i - 1, "(") {
            continue;
        }
        let verb = main_verb(tokens, i);
        if !nested || is_nested_change(tokens, verb, family) {
            risks.extend(change_risk(tokens, verb, family));
        }
    }
    risks
}

/// SQL Server needs no `;` between statements, so any keyword may start one.
fn batch_risks(tokens: &[Token]) -> Vec<Risk> {
    let family = SqlFamily::TSql;
    let mut risks = Vec::new();
    let mut i = 0;
    while i < tokens.len() && !is_definition(tokens, i, family) {
        if let Some(action) = destructive_action(tokens, i, family) {
            risks.push((RiskKind::DestructiveAlter, None));
            // Past the action, or its `DROP INDEX` would count again.
            i = action + 1;
            continue;
        }
        if is_word(tokens, i, &["UPDATE", "DELETE"]) {
            if starts_batch_change(tokens, i) {
                risks.extend(change_risk(tokens, i, family));
            }
        } else {
            risks.extend(object_risks(tokens, i, family));
        }
        i += 1;
    }
    risks
}

fn starts_batch_change(tokens: &[Token], i: usize) -> bool {
    if are_words(tokens, i, &["UPDATE", "STATISTICS"]) {
        return false;
    }
    let Some(before) = i.checked_sub(1) else {
        return true;
    };
    if is_symbol(tokens, before, "(") {
        return is_nested_change(tokens, i, SqlFamily::TSql);
    }
    // `SET NOCOUNT ON` also ends in `ON`, so look for a foreign key action.
    if is_word(tokens, before, &["ON"]) {
        return !(is_word(tokens, i + 1, &["CASCADE", "SET"])
            || are_words(tokens, i + 1, &["NO", "ACTION"]));
    }
    !(is_symbol(tokens, before, ",")
        || is_symbol(tokens, before, ".")
        || is_word(
            tokens,
            before,
            &[
                "THEN", "FOR", "AFTER", "BEFORE", "OF", "GRANT", "REVOKE", "DENY",
            ],
        ))
}

/// Where the statement that runs begins, or `None` for an `EXPLAIN` that only
/// plans it.
fn executed_start(tokens: &[Token]) -> Option<usize> {
    if !is_word(tokens, 0, &["EXPLAIN"]) {
        return Some(0);
    }
    let mut analyze = false;
    let mut i = 1;
    if is_symbol(tokens, i, "(") {
        while i < tokens.len() && !(is_symbol(tokens, i, ")") && tokens[i].depth == 0) {
            if is_word(tokens, i, &["ANALYZE", "ANALYSE"]) {
                analyze = !is_word(tokens, i + 1, &["FALSE", "OFF", "0"]);
            }
            i += 1;
        }
        i += 1;
    } else {
        loop {
            if is_word(tokens, i, &["ANALYZE", "ANALYSE"]) {
                analyze = true;
                i += 1;
            } else if is_word(tokens, i, &["VERBOSE"]) {
                i += 1;
            } else if is_word(tokens, i, &["FORMAT"]) && is_symbol(tokens, i + 1, "=") {
                i += 3;
            } else {
                break;
            }
        }
    }
    analyze.then_some(i)
}

/// The verb after `WITH a AS (...), b AS (...)`, or `i` without a CTE.
fn main_verb(tokens: &[Token], i: usize) -> usize {
    if !is_word(tokens, i, &["WITH"]) {
        return i;
    }
    let depth = tokens[i].depth;
    (i + 1..tokens.len())
        .take_while(|&j| tokens[j].depth >= depth)
        .find(|&j| {
            tokens[j].depth == depth
                && tokens[j].kind == TokenKind::Word
                && is_symbol(tokens, j - 1, ")")
                && !is_word(tokens, j, &["AS"])
        })
        .unwrap_or(i)
}

/// `update` and `delete` can be column names in parentheses.
fn is_nested_change(tokens: &[Token], i: usize, family: SqlFamily) -> bool {
    if is_word(tokens, i, &["UPDATE"]) {
        has_clause(tokens, i, "SET", family)
    } else {
        is_word(tokens, i + 1, &["FROM"])
    }
}

fn change_risk(tokens: &[Token], i: usize, family: SqlFamily) -> Option<Risk> {
    let kind = if is_word(tokens, i, &["UPDATE"]) {
        RiskKind::UpdateAll
    } else if is_word(tokens, i, &["DELETE"]) {
        RiskKind::DeleteAll
    } else {
        return None;
    };
    (!has_clause(tokens, i, "WHERE", family)).then_some((kind, None))
}

/// Whether the statement at `start` has `keyword` outside its subqueries.
fn has_clause(tokens: &[Token], start: usize, keyword: &str, family: SqlFamily) -> bool {
    let depth = tokens[start].depth;
    (start + 1..tokens.len())
        .take_while(|&i| tokens[i].depth >= depth)
        .filter(|&i| tokens[i].depth == depth)
        // The statements that could bring a `WHERE` of their own.
        .take_while(|&i| {
            family != SqlFamily::TSql
                || !is_word(tokens, i, &["SELECT", "UPDATE", "DELETE", "CREATE"])
        })
        .any(|i| is_word(tokens, i, &[keyword]))
}

fn object_risks(tokens: &[Token], i: usize, family: SqlFamily) -> Vec<Risk> {
    if is_word(tokens, i, &["TRUNCATE"])
        && (family != SqlFamily::TSql || is_word(tokens, i + 1, &["TABLE"]))
    {
        return vec![(RiskKind::Truncate, None)];
    }
    if is_word(tokens, i, &["DROP"]) {
        return drop_risks(tokens, i, family);
    }
    if destructive_action(tokens, i, family).is_some() {
        return vec![(RiskKind::DestructiveAlter, None)];
    }
    Vec::new()
}

/// What `DROP` can be followed by when a plain list of names comes next.
const NAMED_OBJECTS: &[&[&str]] = &[
    &["TABLE"],
    &["TEMPORARY", "TABLE"],
    &["FOREIGN", "TABLE"],
    &["VIEW"],
    &["MATERIALIZED", "VIEW"],
    &["INDEX"],
    &["SEQUENCE"],
    &["FUNCTION"],
    &["PROCEDURE"],
    &["PROC"],
    &["ROUTINE"],
    &["AGGREGATE"],
    &["TRIGGER"],
    &["EVENT", "TRIGGER"],
    &["RULE"],
    &["POLICY"],
    &["SCHEMA"],
    &["DATABASE"],
    &["TYPE"],
    &["DOMAIN"],
    &["EXTENSION"],
    &["ROLE"],
    &["USER"],
    &["LOGIN"],
    &["SYNONYM"],
    &["PUBLICATION"],
    &["SUBSCRIPTION"],
    &["TABLESPACE"],
];

fn drop_risks(tokens: &[Token], i: usize, family: SqlFamily) -> Vec<Risk> {
    // `DROP PREPARE` only forgets a prepared statement of this session.
    if is_word(tokens, i + 1, &["PREPARE"]) {
        return Vec::new();
    }
    let named = NAMED_OBJECTS
        .iter()
        .find(|words| are_words(tokens, i + 1, words))
        .filter(|_| !are_words(tokens, i + 1, &["USER", "MAPPING"]));
    let names = match named {
        Some(words) => dropped_names(tokens, i + 1 + words.len()),
        // Mid-batch, an unknown `DROP` may belong to `ALTER ROLE r DROP MEMBER`.
        None if family == SqlFamily::TSql && i > 0 => return Vec::new(),
        None => Vec::new(),
    };
    if names.is_empty() {
        return vec![(RiskKind::Drop, None)];
    }
    names
        .into_iter()
        .map(|name| (RiskKind::Drop, Some(name)))
        .collect()
}

fn dropped_names(tokens: &[Token], mut i: usize) -> Vec<String> {
    if is_word(tokens, i, &["CONCURRENTLY"]) {
        i += 1;
    }
    i = skip_if_exists(tokens, i);
    let mut names = Vec::new();
    loop {
        if let Some((name, after)) = read_name(tokens, i) {
            names.push(name);
            i = after;
        } else {
            // MySQL accounts may be strings: `'al'@'%'`.
            i += 1;
        }
        if is_symbol(tokens, i, "@") {
            i += 2;
        }
        if is_symbol(tokens, i, "(") {
            let depth = tokens[i].depth;
            i += 1;
            while i < tokens.len() && tokens[i].depth > depth {
                i += 1;
            }
            i += 1;
        }
        if is_word(tokens, i, &["ON"]) {
            i = read_name(tokens, i + 1).map_or(i, |(_, after)| after);
        }
        if !is_symbol(tokens, i, ",") {
            return names;
        }
        i += 1;
    }
}

/// The last part of a dotted name, and the index after it.
fn read_name(tokens: &[Token], i: usize) -> Option<(String, usize)> {
    let is_part = |i: usize| {
        tokens
            .get(i)
            .is_some_and(|token| matches!(token.kind, TokenKind::Word | TokenKind::QuotedName))
    };
    if !is_part(i) {
        return None;
    }
    let mut last = i;
    loop {
        let mut next = last + 1;
        // SQL Server allows an empty schema: `shop..orders`.
        while is_symbol(tokens, next, ".") {
            next += 1;
        }
        if next == last + 1 || !is_part(next) {
            return Some((tokens[last].text.clone(), last + 1));
        }
        last = next;
    }
}

fn skip_if_exists(tokens: &[Token], i: usize) -> usize {
    if are_words(tokens, i, &["IF", "EXISTS"]) {
        i + 2
    } else {
        i
    }
}

/// Index of the first `ALTER TABLE` action that loses or rewrites data.
fn destructive_action(tokens: &[Token], i: usize, family: SqlFamily) -> Option<usize> {
    if !is_word(tokens, i, &["ALTER"]) {
        return None;
    }
    let object = if is_word(tokens, i + 1, &["FOREIGN"]) {
        i + 2
    } else {
        i + 1
    };
    if !is_word(tokens, object, &["TABLE", "TYPE"]) {
        return None;
    }
    let mut name = skip_if_exists(tokens, object + 1);
    if is_word(tokens, name, &["ONLY"]) {
        name += 1;
    }
    let (_, mut action) = read_name(tokens, name)?;
    if is_symbol(tokens, action, "*") {
        action += 1;
    }
    let depth = tokens[i].depth;
    loop {
        if is_destructive_action(tokens, action, family) {
            return Some(action);
        }
        // T-SQL takes one action; after its commas come columns, not actions.
        if family == SqlFamily::TSql {
            return None;
        }
        action = 1
            + (action..tokens.len())
                .find(|&j| tokens[j].depth == depth && is_symbol(tokens, j, ","))?;
    }
}

fn is_destructive_action(tokens: &[Token], i: usize, family: SqlFamily) -> bool {
    if is_word(tokens, i, &["DROP", "MODIFY", "CHANGE", "TRUNCATE"]) {
        return true;
    }
    if !is_word(tokens, i, &["ALTER"]) {
        return false;
    }
    let column = if is_word(tokens, i + 1, &["COLUMN", "ATTRIBUTE"]) {
        i + 2
    } else {
        i + 1
    };
    if family == SqlFamily::TSql {
        // `ALTER COLUMN a ADD|DROP MASKED` changes a property, not the type.
        return !is_word(tokens, column + 1, &["ADD", "DROP"]);
    }
    is_word(tokens, column + 1, &["TYPE"])
        || are_words(tokens, column + 1, &["SET", "DATA", "TYPE"])
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sql::{PostgresSql, SqlDialect};
    use RiskKind::*;

    fn kinds(sql: &str) -> Vec<RiskKind> {
        PostgresSql.risks(sql).into_iter().map(|r| r.kind).collect()
    }

    fn drops(sql: &str) -> Vec<Option<String>> {
        PostgresSql
            .risks(sql)
            .into_iter()
            .map(|risk| {
                assert_eq!(risk.kind, Drop, "{sql}");
                risk.object
            })
            .collect()
    }

    fn assert_kinds(cases: &[(&str, &[RiskKind])]) {
        for (sql, expected) in cases {
            assert_eq!(kinds(sql), *expected, "{sql}");
        }
    }

    #[test]
    fn updates_and_deletes_are_risky_without_their_own_where() {
        assert_kinds(&[
            ("DELETE FROM t", &[DeleteAll]),
            ("DELETE FROM t WHERE id = 1", &[]),
            ("delete from t where id = 1", &[]),
            ("UPDATE t SET a = 1", &[UpdateAll]),
            ("UPDATE t SET a = 1 WHERE id = 1", &[]),
            (
                "UPDATE t SET a = (SELECT b FROM c WHERE c.id = 1)",
                &[UpdateAll],
            ),
            ("DELETE FROM t USING u", &[DeleteAll]),
            ("DELETE FROM t RETURNING *", &[DeleteAll]),
            ("UPDATE t SET a = 1 WHERE id = 1 RETURNING a", &[]),
        ]);
    }

    #[test]
    fn data_changes_inside_ctes_are_found() {
        assert_kinds(&[
            (
                "WITH gone AS (DELETE FROM t RETURNING *) SELECT * FROM gone WHERE id = 1",
                &[DeleteAll],
            ),
            (
                "WITH a AS (UPDATE t SET x = 1 RETURNING *) SELECT * FROM a WHERE id = 1",
                &[UpdateAll],
            ),
            (
                "WITH a(id) AS (SELECT 1), b AS (SELECT 2 WHERE true) DELETE FROM t",
                &[DeleteAll],
            ),
            (
                "WITH a AS (SELECT 1) DELETE FROM t WHERE id IN (SELECT * FROM a)",
                &[],
            ),
            (
                "WITH a AS (WITH b AS (SELECT 1) DELETE FROM t RETURNING *) SELECT 1",
                &[DeleteAll],
            ),
        ]);
    }

    #[test]
    fn keywords_that_do_not_start_a_statement_are_ignored() {
        assert_kinds(&[
            ("SELECT 'DELETE FROM t' -- DROP TABLE t", &[]),
            ("SELECT 1 /* a /* b */ ; DROP TABLE t */", &[]),
            ("DO $x$ BEGIN DELETE FROM t; END $x$", &[]),
            (
                "INSERT INTO t VALUES (1) ON CONFLICT (id) DO UPDATE SET a = 1",
                &[],
            ),
            (
                "WITH a AS (SELECT 1) INSERT INTO t SELECT * FROM a ON CONFLICT (id) DO UPDATE SET a = 1",
                &[],
            ),
            ("SELECT * FROM t FOR UPDATE", &[]),
            ("INSERT INTO t (update, delete) VALUES (1, 2)", &[]),
            ("SELECT max(update) FROM t", &[]),
            ("SELECT trim(update FROM a) FROM t", &[]),
            ("GRANT DELETE, UPDATE ON t TO u", &[]),
            (
                "CREATE TABLE c (t_id int REFERENCES t ON DELETE CASCADE)",
                &[],
            ),
            ("CREATE RULE r AS ON INSERT TO t DO DELETE FROM u", &[]),
        ]);
    }

    #[test]
    fn explain_is_risky_only_when_it_runs_the_statement() {
        assert_kinds(&[
            ("EXPLAIN DELETE FROM t", &[]),
            ("EXPLAIN VERBOSE DELETE FROM t", &[]),
            ("EXPLAIN (ANALYZE false, COSTS) DELETE FROM t", &[]),
            (
                "EXPLAIN WITH g AS (DELETE FROM t RETURNING *) SELECT 1",
                &[],
            ),
            ("EXPLAIN ANALYZE DELETE FROM t", &[DeleteAll]),
            ("EXPLAIN ANALYZE VERBOSE DELETE FROM t", &[DeleteAll]),
            ("EXPLAIN (ANALYZE) DELETE FROM t", &[DeleteAll]),
            (
                "EXPLAIN (COSTS off, ANALYZE true) DELETE FROM t",
                &[DeleteAll],
            ),
        ]);
    }

    #[test]
    fn escape_strings_do_not_hide_or_invent_statements() {
        let risks = PostgresSql.risks(r"SELECT E'a\'b'; DELETE FROM t; SELECT 'x'");
        assert_eq!(
            risks,
            vec![StatementRisk {
                kind: DeleteAll,
                sql: "DELETE FROM t".into(),
                object: None,
            }]
        );
        assert_kinds(&[
            (r"SELECT E'a\'; DELETE FROM t'", &[]),
            (r"SELECT E'a\'; DELETE FROM t'; TRUNCATE t", &[Truncate]),
            (r"SELECT '\'; DELETE FROM t", &[DeleteAll]),
        ]);
    }

    #[test]
    fn alters_are_risky_when_they_drop_or_retype() {
        assert_kinds(&[
            ("TRUNCATE t", &[Truncate]),
            ("ALTER TABLE t ADD COLUMN a int", &[]),
            ("ALTER TABLE t ALTER a DROP DEFAULT", &[]),
            ("ALTER TABLE t ALTER COLUMN a DROP NOT NULL", &[]),
            ("ALTER TABLE t RENAME a TO b", &[]),
            ("ALTER TABLE t DROP a", &[DestructiveAlter]),
            ("ALTER TABLE t ALTER a TYPE int", &[DestructiveAlter]),
            (
                "ALTER TABLE IF EXISTS ONLY app.t ADD b numeric(4, 2), ALTER COLUMN a SET DATA TYPE int",
                &[DestructiveAlter],
            ),
            ("ALTER TABLE t DROP a, DROP b", &[DestructiveAlter]),
            ("ALTER TYPE t DROP ATTRIBUTE a", &[DestructiveAlter]),
        ]);
    }

    #[test]
    fn drops_name_each_object() {
        let cases: &[(&str, &[&str])] = &[
            (r#"DROP TABLE IF EXISTS "app"."Users""#, &["Users"]),
            (r#"DROP TABLE "a""b" CASCADE"#, &[r#"a"b"#]),
            ("DROP TABLE a, b", &["a", "b"]),
            ("DROP FUNCTION f(int)", &["f"]),
            ("DROP FUNCTION f(int, text), s.g(int)", &["f", "g"]),
            ("DROP INDEX CONCURRENTLY i", &["i"]),
            ("DROP TRIGGER g ON t", &["g"]),
            ("DROP MATERIALIZED VIEW v", &["v"]),
            ("DROP TABLE produção", &["produção"]),
        ];
        for (sql, names) in cases {
            let expected: Vec<_> = names.iter().map(|n| Some(n.to_string())).collect();
            assert_eq!(drops(sql), expected, "{sql}");
        }
        assert_eq!(drops("DROP OWNED BY bob"), vec![None]);
        assert_eq!(drops("DROP CAST (a AS b)"), vec![None]);
        assert_eq!(drops("DROP USER MAPPING FOR bob SERVER s"), vec![None]);
    }

    #[test]
    fn each_risk_carries_its_own_statement() {
        let risks = PostgresSql.risks("SELECT '😀é'; \n DROP TABLE a ;\nUPDATE t SET n = 'ç';");
        let sql: Vec<_> = risks.iter().map(|r| r.sql.as_str()).collect();
        assert_eq!(sql, vec!["DROP TABLE a", "UPDATE t SET n = 'ç'"]);
    }

    #[test]
    fn malformed_input_never_panics() {
        let samples = [
            r#"WITH a(b) AS (DELETE FROM "é"."x" RETURNING *), c AS (SELECT E'\'😀') UPDATE t SET a = $q$ ; $q$ WHERE b = 'c' /* d */ -- e"#,
            "EXPLAIN (ANALYZE) DELETE FROM t; ALTER TABLE a.b ALTER COLUMN c SET DATA TYPE int, DROP d",
            "DROP TABLE IF EXISTS a.b, [c]]d], `e``f`(g) ON h; DROP USER 'i'@'j'",
            "/*!50000 DROP TABLE t */ GRANT DELETE ON x; CREATE OR ALTER PROCEDURE p",
            ")))(((;;;''\"\"$$",
        ];
        for sample in samples {
            let chars: Vec<char> = sample.chars().collect();
            for cut in 0..=chars.len() {
                let pieces = [
                    chars[..cut].iter().collect::<String>(),
                    chars[cut..].iter().collect::<String>(),
                ];
                for family in [SqlFamily::Postgres, SqlFamily::MySql, SqlFamily::TSql] {
                    statement_risks(&pieces, family);
                }
            }
        }
    }

    #[test]
    fn serializes_in_camel_case() {
        let json = serde_json::to_value(&PostgresSql.risks("DELETE FROM t")[0]).unwrap();
        assert_eq!(
            json,
            serde_json::json!({ "kind": "deleteAll", "sql": "DELETE FROM t", "object": null })
        );
    }
}
