//! Finds statements that destroy data or objects, so the app can warn first.
//!
//! This reads tokens, not a grammar. It never blocks anything: unknown syntax
//! is left alone, and code the text only defines or calls is not followed.

use crate::sql::dollar_tag_len;
use serde::Serialize;
use std::ops::Range;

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

/// The result crosses IPC, and a pasted script can be megabytes long.
const MAX_RISKS: usize = 100;
const MAX_TEXT_CHARS: usize = 2000;

pub fn statement_risks(statements: &[String], family: SqlFamily) -> Vec<StatementRisk> {
    let mut risks = Vec::new();
    if family == SqlFamily::Postgres {
        // The PostgreSQL splitter ends `E'a\'; b'` too early, so read the script
        // whole and cut it here. The newline ends a trailing `--` comment.
        add_risks(&mut risks, &statements.join("\n;"), family);
        return risks;
    }
    for statement in statements {
        if risks.len() == MAX_RISKS {
            break;
        }
        add_risks(&mut risks, statement, family);
    }
    risks
}

fn add_risks(risks: &mut Vec<StatementRisk>, sql: &str, family: SqlFamily) {
    let chars: Vec<char> = sql.chars().collect();
    let tokens = lex(&chars, family);
    for (piece, range) in pieces(&tokens, chars.len(), family) {
        let found = match family {
            SqlFamily::TSql => batch_risks(piece),
            SqlFamily::Postgres | SqlFamily::MySql => single_statement_risks(piece, family)
                .into_iter()
                .map(|risk| (risk, range.clone()))
                .collect(),
        };
        for ((kind, object), range) in found {
            if !push(risks, kind, &chars[range], object.as_deref()) {
                return;
            }
        }
    }
}

/// Adds a risk within the limits every engine shares. `false` once the list is full.
pub fn push_risk(
    risks: &mut Vec<StatementRisk>,
    kind: RiskKind,
    sql: &str,
    object: Option<&str>,
) -> bool {
    let chars: Vec<char> = sql.chars().collect();
    push(risks, kind, &chars, object)
}

fn push(
    risks: &mut Vec<StatementRisk>,
    kind: RiskKind,
    sql: &[char],
    object: Option<&str>,
) -> bool {
    if risks.len() >= MAX_RISKS {
        return false;
    }
    risks.push(StatementRisk {
        kind,
        sql: clip(sql),
        object: object.map(|name| clip(&name.chars().collect::<Vec<_>>())),
    });
    true
}

fn clip(chars: &[char]) -> String {
    let Some(from) = chars.iter().position(|c| !c.is_whitespace()) else {
        return String::new();
    };
    let to = chars
        .iter()
        .rposition(|c| !c.is_whitespace())
        .map_or(from, |last| last + 1);
    let text = &chars[from..to];
    if text.len() <= MAX_TEXT_CHARS {
        return text.iter().collect();
    }
    text[..MAX_TEXT_CHARS - 1].iter().chain(&['…']).collect()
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
    /// For the first token inside a MySQL `/*! ... */`, where that comment opens.
    start: usize,
    end: usize,
    /// Parentheses around the token. `(` and `)` have the depth outside them.
    depth: usize,
}

fn lex(chars: &[char], family: SqlFamily) -> Vec<Token> {
    let mut tokens = Vec::new();
    let mut depth = 0usize;
    let mut in_versioned_comment = false;
    let mut versioned_comments = Vec::new();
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
                versioned_comments.push((tokens.len(), start));
                i += 3;
                while chars.get(i).is_some_and(char::is_ascii_digit) {
                    i += 1;
                }
                continue;
            }
            let end = comment_end(chars, i, family != SqlFamily::MySql);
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
            i = end.unwrap_or(chars.len());
            tokens.push(Token {
                kind: TokenKind::Literal,
                text: String::new(),
                start,
                end: i,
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
                i = end.unwrap_or(chars.len());
                tokens.push(Token {
                    kind: TokenKind::Literal,
                    text: String::new(),
                    start,
                    end: i,
                    depth,
                });
                continue;
            }
        }
        if let Some(close) = name_quote(c, family) {
            let end = quoted_end(chars, i, close, false);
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
                end: i,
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
                end: i,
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
            end: i + 1,
            depth,
        });
        if c == '(' {
            depth += 1;
        }
        i += 1;
    }
    for (first, start) in versioned_comments {
        if let Some(token) = tokens.get_mut(first) {
            token.start = start;
        }
    }
    tokens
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

/// Cuts at `;`, with the characters of each piece from its first token on, so
/// a long comment above a statement cannot fill the excerpt.
fn pieces(tokens: &[Token], len: usize, family: SqlFamily) -> Vec<(&[Token], Range<usize>)> {
    // A MySQL or T-SQL body holds statements that do not run now.
    if family != SqlFamily::Postgres && is_definition(tokens, 0, family) {
        return vec![(tokens, 0..len)];
    }
    let first_char = |from: usize| tokens.get(from).map_or(len, |token| token.start);
    let mut pieces = Vec::new();
    let mut from = 0;
    let mut i = 0;
    while i < tokens.len() {
        if is_symbol(tokens, i, ";") {
            pieces.push((&tokens[from..i], first_char(from)..tokens[i].start));
            from = i + 1;
        } else if is_word(tokens, from, &["CREATE"]) && are_words(tokens, i, &["BEGIN", "ATOMIC"]) {
            i = atomic_body_end(tokens, i).unwrap_or(i);
        }
        i += 1;
    }
    pieces.push((&tokens[from..], first_char(from)..len));
    pieces
}

/// The `END` of a PostgreSQL `BEGIN ATOMIC` body, or `None` when it is not closed.
fn atomic_body_end(tokens: &[Token], begin: usize) -> Option<usize> {
    let mut open = 1;
    for i in begin + 2..tokens.len() {
        // Bodies do not nest, so another one means this one has no `END`.
        if are_words(tokens, i, &["BEGIN", "ATOMIC"]) {
            return None;
        }
        // `AS end` and `t.end` are names.
        if is_word(tokens, i - 1, &["AS"]) || is_symbol(tokens, i - 1, ".") {
            continue;
        }
        if is_word(tokens, i, &["CASE"]) {
            open += 1;
        } else if is_word(tokens, i, &["END"]) {
            open -= 1;
            if open == 0 {
                return Some(i);
            }
        }
    }
    None
}

/// In T-SQL only a module runs to the end of its batch. Another statement can
/// follow `CREATE TABLE` with no semicolon.
fn is_definition(tokens: &[Token], i: usize, family: SqlFamily) -> bool {
    if family != SqlFamily::TSql {
        return is_word(tokens, i, &["CREATE"]);
    }
    if is_permission(tokens, i) {
        return false;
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

/// `GRANT CREATE VIEW, DELETE ...` or `REVOKE GRANT OPTION FOR UPDATE ...`.
fn is_permission(tokens: &[Token], i: usize) -> bool {
    i > 0
        && (is_symbol(tokens, i - 1, ",")
            || is_word(tokens, i - 1, &["GRANT", "REVOKE", "DENY", "FOR"]))
}

type Risk = (RiskKind, Option<String>);

fn single_statement_risks(tokens: &[Token], family: SqlFamily) -> Vec<Risk> {
    let start = if is_definition(tokens, 0, family) {
        created_table_query(tokens, family)
    } else {
        executed_start(tokens)
    };
    let Some(start) = start else {
        return Vec::new();
    };
    let mut risks = object_risks(tokens, start, family);
    for i in start..tokens.len() {
        let nested = i != start;
        if risks.len() >= MAX_RISKS {
            break;
        }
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

/// The query of a PostgreSQL `CREATE TABLE ... AS`, which runs now and may change
/// data in its CTEs. Views cannot, and `WITH NO DATA` skips the query.
fn created_table_query(tokens: &[Token], family: SqlFamily) -> Option<usize> {
    if family != SqlFamily::Postgres {
        return None;
    }
    let mut table = 1;
    while is_word(
        tokens,
        table,
        &["GLOBAL", "LOCAL", "TEMP", "TEMPORARY", "UNLOGGED"],
    ) {
        table += 1;
    }
    let skipped = tokens
        .len()
        .checked_sub(3)
        .is_some_and(|i| are_words(tokens, i, &["WITH", "NO", "DATA"]));
    if skipped || !is_word(tokens, table, &["TABLE"]) {
        return None;
    }
    (table + 1..tokens.len())
        .find(|&i| tokens[i].depth == tokens[0].depth && is_word(tokens, i, &["AS"]))
        .map(|i| i + 1)
}

/// SQL Server needs no `;` between statements, so any keyword may start one.
/// Each risk has the characters of its own statement.
fn batch_risks(tokens: &[Token]) -> Vec<(Risk, Range<usize>)> {
    let family = SqlFamily::TSql;
    let mut risks = Vec::new();
    let mut cte = None;
    let mut i = 0;
    while i < tokens.len() && risks.len() < MAX_RISKS && !is_definition(tokens, i, family) {
        if is_word(tokens, i, &["WITH"]) {
            cte = Some((i, main_verb(tokens, i)));
        }
        let action = destructive_action(tokens, i, family);
        let found = if action.is_some() {
            if is_temporary_name(tokens, i + 2) {
                Vec::new()
            } else {
                vec![(RiskKind::DestructiveAlter, None)]
            }
        } else if !is_word(tokens, i, &["UPDATE", "DELETE"]) {
            object_risks(tokens, i, family)
        } else if starts_batch_change(tokens, i) {
            change_risk(tokens, i, family).into_iter().collect()
        } else {
            Vec::new()
        };
        // Past the action, or its `DROP INDEX` would count again.
        let verb = action.unwrap_or(i);
        if !found.is_empty() {
            let from = match cte {
                Some((with, main)) if main == i => with,
                _ => i,
            };
            let last = statement_end(tokens, verb, family) - 1;
            let range = tokens[from].start..tokens[last].end;
            risks.extend(found.into_iter().map(|risk| (risk, range.clone())));
        }
        i = verb + 1;
    }
    risks
}

/// Index after the last token of the statement whose verb is at `verb`.
fn statement_end(tokens: &[Token], verb: usize, family: SqlFamily) -> usize {
    let depth = tokens[verb].depth;
    let mut awaits_set = is_word(tokens, verb, &["UPDATE"]);
    let mut open_cases = 0;
    for (i, token) in tokens.iter().enumerate().skip(verb + 1) {
        if token.depth < depth {
            return i;
        }
        if family != SqlFamily::TSql || token.depth > depth {
            continue;
        }
        if is_word(tokens, i, &["CASE"]) {
            open_cases += 1;
        } else if open_cases > 0 {
            if is_word(tokens, i, &["END"]) {
                open_cases -= 1;
            }
        } else if awaits_set && is_word(tokens, i, &["SET"]) {
            awaits_set = false;
        } else if starts_batch_statement(tokens, i) {
            return i;
        }
    }
    tokens.len()
}

/// Reserved T-SQL words that begin a statement, or end the block around one.
const BATCH_KEYWORDS: &[&str] = &[
    "ALTER",
    "BACKUP",
    "BEGIN",
    "BREAK",
    "CLOSE",
    "COMMIT",
    "CONTINUE",
    "DBCC",
    "DEALLOCATE",
    "DECLARE",
    "DENY",
    "DROP",
    "ELSE",
    "END",
    "EXEC",
    "EXECUTE",
    "FETCH",
    "GOTO",
    "GRANT",
    "INSERT",
    "KILL",
    "OPEN",
    "PRINT",
    "RAISERROR",
    "RESTORE",
    "RETURN",
    "REVOKE",
    "ROLLBACK",
    "SAVE",
    "SELECT",
    "SET",
    "TRUNCATE",
    "USE",
    "WAITFOR",
    "WHILE",
];

fn starts_batch_statement(tokens: &[Token], i: usize) -> bool {
    if is_word(tokens, i, &["UPDATE", "DELETE"]) {
        return are_words(tokens, i, &["UPDATE", "STATISTICS"]) || starts_batch_change(tokens, i);
    }
    if is_word(tokens, i, &["IF"]) {
        // Not the `IF EXISTS` of `DROP TABLE IF EXISTS t`.
        return !is_word(tokens, i + 1, &["EXISTS"]) || is_symbol(tokens, i + 2, "(");
    }
    if is_word(tokens, i, &["MERGE"]) {
        return !is_word(tokens, i + 1, &["JOIN"]);
    }
    if is_word(tokens, i, &["CREATE"]) {
        return !is_permission(tokens, i);
    }
    is_word(tokens, i, BATCH_KEYWORDS)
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
    !(is_permission(tokens, i)
        || is_symbol(tokens, before, ".")
        || is_word(tokens, before, &["THEN", "AFTER", "BEFORE", "OF"]))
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
        while i < tokens.len() && !(is_symbol(tokens, i, ")") && tokens[i].depth == tokens[0].depth)
        {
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
    let mut next = i + 1;
    if is_word(tokens, next, &["RECURSIVE"]) {
        next += 1;
    }
    loop {
        // One token for the name, which may be a word such as `update`.
        next = skip_parentheses(tokens, next + 1);
        if !is_word(tokens, next, &["AS"]) {
            return i;
        }
        next += 1;
        while is_word(tokens, next, &["NOT", "MATERIALIZED"]) {
            next += 1;
        }
        if !is_symbol(tokens, next, "(") {
            return i;
        }
        next = skip_parentheses(tokens, next);
        // `SEARCH ... SET name`, then `CYCLE ... USING name`.
        for (clause, last) in [("SEARCH", "SET"), ("CYCLE", "USING")] {
            if is_word(tokens, next, &[clause]) {
                while next < tokens.len() && !is_word(tokens, next, &[last]) {
                    next += 1;
                }
                next += 2;
            }
        }
        if !is_symbol(tokens, next, ",") {
            return next;
        }
        next += 1;
    }
}

/// Index after the group that opens at `i`, or `i` when none does.
fn skip_parentheses(tokens: &[Token], i: usize) -> usize {
    if !is_symbol(tokens, i, "(") {
        return i;
    }
    let depth = tokens[i].depth;
    let mut end = i + 1;
    while end < tokens.len() && tokens[end].depth > depth {
        end += 1;
    }
    end + 1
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
    if has_clause(tokens, i, "WHERE", family)
        || (family == SqlFamily::TSql && changes_temporary_table(tokens, i))
    {
        return None;
    }
    Some((kind, None))
}

/// Whether the T-SQL `UPDATE` or `DELETE` at `verb` changes a temporary table or
/// a table variable, by name or by an alias from its own `FROM`.
fn changes_temporary_table(tokens: &[Token], verb: usize) -> bool {
    let mut target = verb + 1;
    if is_word(tokens, target, &["TOP"]) {
        let count = target + 1;
        target = skip_parentheses(tokens, count);
        if target == count {
            target += 1;
        }
        if is_word(tokens, target, &["PERCENT"]) {
            target += 1;
        }
    }
    if is_word(tokens, target, &["FROM"]) {
        target += 1;
    }
    let Some((name, after)) = read_name(tokens, target) else {
        return false;
    };
    // An alias has one part and wins over a table of the same name.
    let mut sources = Vec::new();
    if after == target + 1 {
        sources = aliased_tables(tokens, verb, after, &name);
    }
    if sources.is_empty() {
        sources.push(target);
    }
    sources.into_iter().all(|i| is_temporary_name(tokens, i))
}

/// Where each table called `alias` in the `FROM` of the statement at `verb` is named.
fn aliased_tables(tokens: &[Token], verb: usize, from: usize, alias: &str) -> Vec<usize> {
    let depth = tokens[verb].depth;
    let end = statement_end(tokens, verb, SqlFamily::TSql);
    let Some(from) =
        (from..end).find(|&i| tokens[i].depth == depth && is_word(tokens, i, &["FROM"]))
    else {
        return Vec::new();
    };
    (from..end)
        .filter(|&i| {
            tokens[i].depth == depth
                && (is_word(tokens, i, &["FROM", "JOIN"]) || is_symbol(tokens, i, ","))
        })
        .map(|i| i + 1)
        .filter(|&table| {
            let Some((_, mut after)) = read_name(tokens, table) else {
                return false;
            };
            if is_word(tokens, after, &["AS"]) {
                after += 1;
            }
            after < end
                && matches!(tokens[after].kind, TokenKind::Word | TokenKind::QuotedName)
                && tokens[after].text.eq_ignore_ascii_case(alias)
        })
        .collect()
}

/// Whether the T-SQL name at `i` is a `#table` or an `@variable`. `[@t]` is a
/// lasting table.
fn is_temporary_name(tokens: &[Token], i: usize) -> bool {
    read_name(tokens, i).is_some_and(|(name, after)| {
        name.starts_with('#')
            || (name.starts_with('@') && tokens[after - 1].kind == TokenKind::Word)
    })
}

/// Whether the statement at `verb` has `keyword` outside its subqueries.
fn has_clause(tokens: &[Token], verb: usize, keyword: &str, family: SqlFamily) -> bool {
    let depth = tokens[verb].depth;
    (verb + 1..statement_end(tokens, verb, family))
        .any(|i| tokens[i].depth == depth && is_word(tokens, i, &[keyword]))
}

fn object_risks(tokens: &[Token], i: usize, family: SqlFamily) -> Vec<Risk> {
    if is_word(tokens, i, &["TRUNCATE"])
        && (family != SqlFamily::TSql || is_word(tokens, i + 1, &["TABLE"]))
    {
        if family == SqlFamily::TSql && is_temporary_name(tokens, i + 2) {
            return Vec::new();
        }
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
    if family == SqlFamily::TSql && is_alter_action(tokens, i) {
        return Vec::new();
    }
    // `DROP PREPARE` and the MySQL `DROP TEMPORARY TABLE` only affect this session.
    if is_word(tokens, i + 1, &["PREPARE", "TEMPORARY"]) {
        return Vec::new();
    }
    let named = NAMED_OBJECTS
        .iter()
        .find(|words| are_words(tokens, i + 1, words))
        .filter(|_| !are_words(tokens, i + 1, &["USER", "MAPPING"]));
    let names = match named {
        Some(words) => dropped_names(tokens, i + 1 + words.len()),
        None => Vec::new(),
    };
    if names.is_empty() {
        return vec![(RiskKind::Drop, None)];
    }
    // Only these are temporary with a `#`: a login may start with one and last.
    let may_be_temporary = family == SqlFamily::TSql
        && is_word(tokens, i + 1, &["TABLE", "PROCEDURE", "PROC", "INDEX"]);
    names
        .into_iter()
        .filter(|dropped| !(may_be_temporary && is_temporary_name(tokens, dropped.owner)))
        .map(|dropped| (RiskKind::Drop, Some(dropped.name)))
        .collect()
}

/// Whether the `DROP` at `i` is part of a T-SQL `ALTER`, as in
/// `ALTER ROLE r DROP MEMBER m`. `ALTER TABLE` is read by `destructive_action`.
fn is_alter_action(tokens: &[Token], i: usize) -> bool {
    let target = i + 1;
    let names_object = tokens
        .get(target)
        .is_some_and(|token| token.kind == TokenKind::Word);
    if !names_object || (i > 0 && (is_symbol(tokens, i - 1, "(") || is_symbol(tokens, i - 1, ",")))
    {
        return true;
    }
    if is_word(tokens, target, &["EVENT"]) {
        return !is_word(tokens, target + 1, &["SESSION", "NOTIFICATION"]);
    }
    if is_word(tokens, target, &["CREDENTIAL"]) {
        return i >= 3 && are_words(tokens, i - 3, &["ALTER", "LOGIN"]);
    }
    is_word(
        tokens,
        target,
        &[
            "ALL",
            "BLOCK",
            "ENCRYPTION",
            "FILE",
            "FILTER",
            "HIDDEN",
            "MASKED",
            "MEMBER",
            "NOT",
            "PERSISTED",
            "PLATFORM",
            "ROWGUIDCOL",
            "SPARSE",
            "TARGET",
        ],
    )
}

struct DroppedName {
    name: String,
    /// Index of the table after `ON`, or else of the name itself.
    owner: usize,
}

fn dropped_names(tokens: &[Token], mut i: usize) -> Vec<DroppedName> {
    if is_word(tokens, i, &["CONCURRENTLY"]) {
        i += 1;
    }
    i = skip_if_exists(tokens, i);
    let mut names: Vec<DroppedName> = Vec::new();
    loop {
        if let Some((name, after)) = read_name(tokens, i) {
            names.push(DroppedName { name, owner: i });
            i = after;
        } else {
            // MySQL accounts may be strings: `'al'@'%'`.
            i += 1;
        }
        if is_symbol(tokens, i, "@") {
            i += 2;
        }
        i = skip_parentheses(tokens, i);
        if is_word(tokens, i, &["ON"]) {
            if let Some((_, after)) = read_name(tokens, i + 1) {
                if let Some(dropped) = names.last_mut() {
                    dropped.owner = i + 1;
                }
                i = after;
            }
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
            ("SELECT (1; EXPLAIN (ANALYZE) DELETE FROM t", &[DeleteAll]),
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
    fn a_leading_comment_is_left_out_of_the_excerpt() {
        let note = "é".repeat(3000);
        let risks = PostgresSql.risks(&format!(
            "/* {note} */ DELETE /* all */ FROM t;\n-- {note}\nDROP TABLE a"
        ));
        let sql: Vec<_> = risks.iter().map(|r| r.sql.as_str()).collect();
        assert_eq!(sql, vec!["DELETE /* all */ FROM t", "DROP TABLE a"]);
    }

    #[test]
    fn a_table_created_from_a_data_change_is_risky() {
        assert_kinds(&[
            (
                "CREATE TABLE archive AS WITH moved AS (DELETE FROM events RETURNING *) SELECT * FROM moved",
                &[DeleteAll],
            ),
            (
                "CREATE TEMP TABLE IF NOT EXISTS a (b) WITH (fillfactor = 70) AS (WITH m AS (UPDATE t SET x = 1 RETURNING x) TABLE m) WITH DATA",
                &[UpdateAll],
            ),
            (
                "CREATE TABLE a AS WITH m AS (DELETE FROM t WHERE id = 1 RETURNING *) SELECT * FROM m",
                &[],
            ),
            (
                "CREATE TABLE a AS WITH m AS (DELETE FROM t RETURNING *) SELECT * FROM m WITH NO DATA",
                &[],
            ),
            ("CREATE TABLE a AS SELECT 1", &[]),
            ("CREATE TABLE a (b int GENERATED ALWAYS AS (c) STORED)", &[]),
            (
                "CREATE VIEW v AS WITH m AS (DELETE FROM t RETURNING *) SELECT * FROM m",
                &[],
            ),
            (
                "EXPLAIN CREATE TABLE a AS WITH m AS (DELETE FROM t RETURNING *) SELECT * FROM m",
                &[],
            ),
            (
                "EXPLAIN ANALYZE CREATE TABLE a AS WITH m AS (DELETE FROM t RETURNING *) SELECT * FROM m",
                &[DeleteAll],
            ),
        ]);
    }

    #[test]
    fn malformed_input_never_panics() {
        let samples = [
            r#"WITH a(b) AS (DELETE FROM "é"."x" RETURNING *), c AS (SELECT E'\'😀') UPDATE t SET a = $q$ ; $q$ WHERE b = 'c' /* d */ -- e"#,
            "EXPLAIN (ANALYZE) DELETE FROM t; ALTER TABLE a.b ALTER COLUMN c SET DATA TYPE int, DROP d",
            "DROP TABLE IF EXISTS a.b, [c]]d], `e``f`(g) ON h; DROP USER 'i'@'j'",
            "DELETE TOP (1) PERCENT x FROM #t AS x, a..b JOIN @c x; UPDATE TOP 5 x SET a = 1 FROM #t x",
            "CREATE TABLE a (b) AS (WITH c AS (DELETE FROM d RETURNING *) TABLE c) WITH NO DATA",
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

    fn assert_bounded(risks: &[StatementRisk]) {
        assert_eq!(risks.len(), 100);
        for risk in risks {
            assert!(risk.sql.chars().count() <= 2000);
        }
    }

    #[test]
    fn output_is_bounded() {
        let lines = "DROP TABLE x\n".repeat(3000);
        assert_bounded(&statement_risks(
            std::slice::from_ref(&lines),
            SqlFamily::TSql,
        ));
        assert_bounded(&PostgresSql.risks(&"DROP TABLE x;".repeat(3000)));

        let names = vec!["tabela_ção"; 3000].join(", ");
        for family in [SqlFamily::Postgres, SqlFamily::MySql, SqlFamily::TSql] {
            let risks = statement_risks(&[format!("DROP TABLE {names}")], family);
            assert_bounded(&risks);
            assert_eq!(risks[0].sql.chars().count(), 2000);
            assert!(risks[0].sql.ends_with('…'));
        }
    }

    #[test]
    fn long_text_is_cut_between_characters() {
        let fits = format!("DELETE FROM t{}", "é".repeat(1987));
        assert_eq!(PostgresSql.risks(&fits)[0].sql, fits);
        let long = format!("DELETE FROM t{}", "😀".repeat(1988));
        let expected = format!("DELETE FROM t{}…", "😀".repeat(1986));
        assert_eq!(PostgresSql.risks(&long)[0].sql, expected);
        let name = PostgresSql.risks(&format!("DROP TABLE {}", "ç".repeat(5000)));
        assert_eq!(name[0].object.as_ref().unwrap().chars().count(), 2000);
    }

    #[test]
    fn an_unclosed_string_is_read_in_linear_time() {
        let inserts = |count| "INSERT INTO t VALUES (1);\n".repeat(count);
        let unclosed = |count| {
            let sql = format!(
                "SELECT E'C:\\';\n{}SELECT 'x'; DELETE FROM t",
                inserts(count)
            );
            let statements = PostgresSql.split_statements(&sql);
            assert!(statements.len() > count);
            statements
        };
        let time = |statements: &[String], reads| {
            let started = std::time::Instant::now();
            for _ in 0..reads {
                // The string closes at the quote before `x` and `'; DELETE` opens another.
                assert_eq!(statement_risks(statements, SqlFamily::Postgres), vec![]);
            }
            started.elapsed()
        };
        // Both sides read the same amount of text, so a busy machine slows them alike and one calm
        // round is enough. The long text takes about as long as the short ones when linear, 16
        // times as long when quadratic.
        let (short, long) = (unclosed(1_250), unclosed(20_000));
        let rounds: Vec<_> = (0..5).map(|_| (time(&short, 16), time(&long, 1))).collect();
        assert!(
            rounds.iter().any(|(short, long)| *long < *short * 4),
            "{rounds:?}"
        );

        let inserts = inserts(20_000);
        let closed = format!("SELECT E'C:\\'; {inserts}'; DELETE FROM t");
        assert_eq!(kinds(&closed), vec![DeleteAll]);
    }

    #[test]
    fn statements_after_a_create_are_found() {
        assert_kinds(&[
            (
                r"CREATE TABLE a (b text DEFAULT E'\''); DELETE FROM t;",
                &[DeleteAll],
            ),
            (
                "CREATE FUNCTION f() RETURNS void BEGIN ATOMIC DELETE FROM a; SELECT CASE WHEN true THEN 1 END AS end; DELETE FROM b; END; TRUNCATE t",
                &[Truncate],
            ),
            (
                "CREATE FUNCTION f() RETURNS void BEGIN ATOMIC SELECT 1; DELETE FROM a",
                &[DeleteAll],
            ),
            ("SELECT 1 -- note\n; DELETE FROM t", &[DeleteAll]),
        ]);
    }

    #[test]
    fn the_verb_after_search_and_cycle_clauses_is_found() {
        assert_kinds(&[
            (
                "WITH RECURSIVE a AS (SELECT 1 AS x) SEARCH DEPTH FIRST BY x SET o DELETE FROM t",
                &[DeleteAll],
            ),
            (
                "WITH RECURSIVE a AS (SELECT 1 AS x) CYCLE x SET c USING p UPDATE t SET b = 1",
                &[UpdateAll],
            ),
            (
                "WITH RECURSIVE a AS (SELECT 1) SEARCH BREADTH FIRST BY x, y SET o CYCLE x SET c TO 1 DEFAULT 0 USING p, b AS (SELECT 2) DELETE FROM t",
                &[DeleteAll],
            ),
            ("WITH update AS (SELECT 1) SELECT * FROM update", &[]),
        ]);
    }
}
