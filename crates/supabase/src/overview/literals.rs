//! A running query keeps the values it was written with, which can be emails, keys and passwords.

use std::ops::Range;

const PLACEHOLDER: &str = "'…'";
/// Shorter numbers are ids and limits; longer ones can be phone or card numbers.
const LONG_NUMBER: usize = 7;

/// `sql` with a placeholder for every string literal and long number, and without its comments. A
/// literal or a comment without an end runs to the end of the text, which the server may have cut.
///
/// Whether a backslash escapes a quote depends on the session's `standard_conforming_strings`, which
/// is not known here, so what either reading takes for a literal is hidden.
pub(super) fn without_literals(sql: &str) -> String {
    let mut hidden = hidden(sql, false);
    hidden.extend(self::hidden(sql, true));
    hidden.sort_by_key(|part| part.range.start);
    let mut out = String::with_capacity(sql.len());
    let mut at = 0;
    let mut parts = hidden.into_iter().peekable();
    while let Some(mut part) = parts.next() {
        while let Some(next) = parts.next_if(|next| next.range.start < part.range.end) {
            part.range.end = part.range.end.max(next.range.end);
            part.literal |= next.literal;
        }
        out.push_str(&sql[at..part.range.start]);
        out.push_str(if part.literal { PLACEHOLDER } else { "" });
        at = part.range.end;
    }
    out.push_str(&sql[at..]);
    out
}

struct Hidden {
    range: Range<usize>,
    /// Otherwise a comment.
    literal: bool,
}

fn hidden(sql: &str, backslash_escapes: bool) -> Vec<Hidden> {
    let mut parts = Vec::new();
    let mut at = 0;
    while let Some(next) = sql[at..].chars().next() {
        let (before, rest) = sql.split_at(at);
        let (length, literal) = if rest.starts_with("--") {
            (rest.find('\n').unwrap_or(rest.len()), Some(false))
        } else if rest.starts_with("/*") {
            (comment_length(rest), Some(false))
        } else if next == '"' {
            (quoted_length(rest, '"', false), None)
        } else if next == '\'' {
            let escapes = backslash_escapes || ends_with_e(before);
            (string_length(rest, escapes), Some(true))
        } else if let Some(tag) = dollar_tag(rest).filter(|_| !ends_in_word(before)) {
            let body = &rest[tag.len()..];
            let length = body.find(tag).map_or(rest.len(), |end| end + 2 * tag.len());
            (length, Some(true))
        } else if next.is_ascii_digit() && !ends_in_word(before) {
            let number = &rest[..number_length(rest)];
            let digits = number.chars().filter(char::is_ascii_hexdigit).count();
            (number.len(), (digits >= LONG_NUMBER).then_some(true))
        } else {
            (next.len_utf8(), None)
        };
        if let Some(literal) = literal {
            parts.push(Hidden {
                range: at..at + length,
                literal,
            });
        }
        at += length;
    }
    parts
}

fn is_word(char: char) -> bool {
    char.is_alphanumeric() || char == '_' || char == '$' || !char.is_ascii()
}

fn ends_in_word(text: &str) -> bool {
    text.ends_with(is_word)
}

/// The prefix that makes a backslash an escape, and not the last letter of a word.
fn ends_with_e(text: &str) -> bool {
    text.strip_suffix(['e', 'E'])
        .is_some_and(|before| !ends_in_word(before))
}

/// With its fraction, exponent, `0x` and the underscores that group digits.
fn number_length(text: &str) -> usize {
    text.find(|char: char| !char.is_ascii_alphanumeric() && char != '_' && char != '.')
        .unwrap_or(text.len())
}

/// A string goes on, with the same rules, in the next quotes when only space with a line break, and
/// comments to the end of a line, stand between.
fn string_length(text: &str, escapes: bool) -> usize {
    let mut length = quoted_length(text, '\'', escapes);
    while let Some(gap) = gap_before_quote(&text[length..]) {
        length += gap;
        length += quoted_length(&text[length..], '\'', escapes);
    }
    length
}

fn gap_before_quote(text: &str) -> Option<usize> {
    let mut at = 0;
    loop {
        let rest = &text[at..];
        if rest.starts_with("--") {
            at += rest.find('\n')?;
        } else if rest.starts_with('\'') {
            return text[..at].contains(['\n', '\r']).then_some(at);
        } else if rest.starts_with(|char: char| char.is_ascii_whitespace() || char == '\u{b}') {
            at += 1;
        } else {
            return None;
        }
    }
}

/// A doubled quote stands for one.
fn quoted_length(text: &str, quote: char, escapes: bool) -> usize {
    let mut chars = text.char_indices().skip(1).peekable();
    while let Some((at, char)) = chars.next() {
        if escapes && char == '\\' {
            chars.next();
        } else if char == quote && chars.next_if(|(_, next)| *next == quote).is_none() {
            return at + quote.len_utf8();
        }
    }
    text.len()
}

/// PostgreSQL nests these.
fn comment_length(text: &str) -> usize {
    let (mut depth, mut at) = (0, 0);
    while let Some(next) = text[at..].chars().next() {
        if text[at..].starts_with("/*") {
            depth += 1;
            at += 2;
        } else if text[at..].starts_with("*/") {
            depth -= 1;
            at += 2;
            if depth == 0 {
                return at;
            }
        } else {
            at += next.len_utf8();
        }
    }
    text.len()
}

/// `$$` or `$tag$` at the start of `text`. A tag cannot start with a digit, as `$1` does.
fn dollar_tag(text: &str) -> Option<&str> {
    let tag = &text.strip_prefix('$')?;
    let end = tag.find('$')?;
    let valid = tag[..end].chars().all(is_word) && !tag.starts_with(|c: char| c.is_ascii_digit());
    valid.then(|| &text[..end + 2])
}

#[cfg(test)]
mod tests {
    use super::without_literals;

    #[test]
    fn every_kind_of_string_literal_is_replaced() {
        for (sql, expected) in [
            ("SELECT 'a', 'b'", "SELECT '…', '…'"),
            ("SELECT 'it''s' || 'x'", "SELECT '…' || '…'"),
            (r"SELECT E'it\'s', e'\\', 'x'", "SELECT E'…', e'…', '…'"),
            ("DO $$ secret 'x' $$; SELECT 1", "DO '…'; SELECT 1"),
            ("SELECT $a$ $$ $b$ $a$, 2", "SELECT '…', 2"),
            (
                "SELECT $1, $2 WHERE a$b$c = 3",
                "SELECT $1, $2 WHERE a$b$c = 3",
            ),
            ("SELECT ''", "SELECT '…'"),
            ("SELECT 'é漢', 1", "SELECT '…', 1"),
        ] {
            assert_eq!(without_literals(sql), expected, "{sql}");
        }
    }

    #[test]
    fn a_quote_that_opens_no_literal_does_not_uncover_the_next_one() {
        for (sql, expected) in [
            (r#"SELECT "it's", 'x'"#, r#"SELECT "it's", '…'"#),
            (r#"SELECT "a""'b", 'x'"#, r#"SELECT "a""'b", '…'"#),
            ("SELECT 1 -- don't\n, 'x'", "SELECT 1 \n, '…'"),
            ("SELECT /* don't /* can't */ */ 'x'", "SELECT  '…'"),
        ] {
            assert_eq!(without_literals(sql), expected, "{sql}");
        }
    }

    /// The text does not say whether a backslash escapes the quote after it.
    #[test]
    fn a_backslash_before_a_quote_hides_what_either_reading_would() {
        for (sql, expected) in [
            (r"SELECT 'it\'s secret'", "SELECT '…'"),
            (r"SELECT 'it\'s secret', 'x' FROM t", "SELECT '…'"),
            (r"SELECT 'c:\', secret, 'x'", "SELECT '…'"),
            (r"SELECT name'c:\', 'x'", "SELECT name'…'"),
            (r"SELECT 'c:\dir', x", "SELECT '…', x"),
        ] {
            assert_eq!(without_literals(sql), expected, "{sql}");
        }
    }

    #[test]
    fn a_string_continued_on_a_new_line_is_one_literal() {
        for (sql, expected) in [
            ("SELECT E'a'\n'b\\'c secret', 1", "SELECT E'…', 1"),
            ("SELECT E'a' -- it's\n  'b\\'c secret', 1", "SELECT E'…', 1"),
            ("SELECT 'a'\n'b', 1", "SELECT '…', 1"),
            ("SELECT 'a'\nFROM t", "SELECT '…'\nFROM t"),
        ] {
            assert_eq!(without_literals(sql), expected, "{sql}");
        }
    }

    #[test]
    fn long_numbers_are_replaced() {
        for (sql, expected) in [
            ("WHERE phone = 5511999998888", "WHERE phone = '…'"),
            ("WHERE a=-1234567 AND b", "WHERE a=-'…' AND b"),
            ("SELECT 4111_1111_1111_1111, 1234.567", "SELECT '…', '…'"),
            ("LIMIT 100000 OFFSET 1.5e3", "LIMIT 100000 OFFSET 1.5e3"),
            (
                "SELECT $12345678, t20260101 FROM \"12345678\"",
                "SELECT $12345678, t20260101 FROM \"12345678\"",
            ),
        ] {
            assert_eq!(without_literals(sql), expected, "{sql}");
        }
    }

    /// The server cuts a long text anywhere.
    #[test]
    fn a_literal_that_was_cut_short_is_replaced_too() {
        for (sql, expected) in [
            ("SELECT 'sk_live_12", "SELECT '…'"),
            ("SELECT 'it''", "SELECT '…'"),
            (r"SELECT E'it\", "SELECT E'…'"),
            ("DO $x$ BEGIN 'a' $x", "DO '…'"),
            ("SELECT \"half", "SELECT \"half"),
            ("SELECT 1 /* half 'a'", "SELECT 1 "),
        ] {
            assert_eq!(without_literals(sql), expected, "{sql}");
        }
    }
}
