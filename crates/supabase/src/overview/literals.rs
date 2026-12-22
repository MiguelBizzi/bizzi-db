//! A running query keeps the values it was written with, which can be emails, keys and passwords.

const PLACEHOLDER: &str = "'…'";

/// `sql` with a placeholder for every string literal, and without its comments. A literal or a
/// comment without an end runs to the end of the text, which the server may have cut.
pub(super) fn without_literals(sql: &str) -> String {
    let mut out = String::with_capacity(sql.len());
    let mut rest = sql;
    while let Some(next) = rest.chars().next() {
        let length = if rest.starts_with("--") {
            rest.find('\n').unwrap_or(rest.len())
        } else if rest.starts_with("/*") {
            comment_length(rest)
        } else if next == '"' {
            let length = quoted_length(rest, '"', false);
            out.push_str(&rest[..length]);
            length
        } else if next == '\'' {
            let length = quoted_length(rest, '\'', ends_with_e(&out));
            out.push_str(PLACEHOLDER);
            length
        } else if let Some(tag) = dollar_tag(rest).filter(|_| !ends_in_word(&out)) {
            out.push_str(PLACEHOLDER);
            let body = &rest[tag.len()..];
            body.find(tag).map_or(rest.len(), |end| end + 2 * tag.len())
        } else {
            out.push(next);
            next.len_utf8()
        };
        rest = &rest[length..];
    }
    out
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
            // Without the E a backslash is a character.
            (r"SELECT 'c:\', 'x'", "SELECT '…', '…'"),
            (r"SELECT name'c:\', 'x'", "SELECT name'…', '…'"),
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
