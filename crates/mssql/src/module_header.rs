use crate::sql::{skip_bracket, skip_comment, skip_quoted_ident};

/// Types the catalog's name and size describe in full. A type outside the list
/// may be an alias whose schema and case the introspected name has lost.
const BUILT_IN_TYPES: &[&str] = &[
    "BIGINT",
    "BINARY",
    "BIT",
    "CHAR",
    "DATE",
    "DATETIME",
    "DATETIME2",
    "DATETIMEOFFSET",
    "DECIMAL",
    "FLOAT",
    "GEOGRAPHY",
    "GEOMETRY",
    "HIERARCHYID",
    "IMAGE",
    "INT",
    "MONEY",
    "NCHAR",
    "NTEXT",
    "NUMERIC",
    "NVARCHAR",
    "REAL",
    "ROWVERSION",
    "SMALLDATETIME",
    "SMALLINT",
    "SMALLMONEY",
    "SQL_VARIANT",
    "SYSNAME",
    "TEXT",
    "TIME",
    "TIMESTAMP",
    "TINYINT",
    "UNIQUEIDENTIFIER",
    "VARBINARY",
    "VARCHAR",
    "XML",
];

/// What follows the header's own `AS` in a view, procedure or scalar function,
/// when the header holds nothing beyond what the designers can write back.
/// `None` means a rebuilt header would lose something, or was not understood.
pub(crate) fn plain_body(definition: &str) -> Option<String> {
    let mut header = Header {
        chars: definition.chars().collect(),
        at: 0,
    };
    header.read()?;
    let body: String = header.chars[header.at..].iter().collect();
    Some(body.trim().to_string())
}

struct Header {
    chars: Vec<char>,
    at: usize,
}

impl Header {
    fn read(&mut self) -> Option<()> {
        if self.takes("CREATE")? {
            if self.takes("OR")? {
                self.expect("ALTER")?;
            }
        } else {
            self.expect("ALTER")?;
        }
        if self.takes("VIEW")? {
            self.object_name()?;
        } else if self.takes("PROCEDURE")? || self.takes("PROC")? {
            self.object_name()?;
            if self.takes_char('(')? {
                self.parameters(true)?;
                self.expect_char(')')?;
            } else if self.peek_char()? == '@' {
                self.parameters(true)?;
            }
            self.execute_as_owner()?;
        } else {
            self.expect("FUNCTION")?;
            self.object_name()?;
            self.expect_char('(')?;
            if !self.takes_char(')')? {
                self.parameters(false)?;
                self.expect_char(')')?;
            }
            self.expect("RETURNS")?;
            self.data_type()?;
            self.execute_as_owner()?;
        }
        self.expect("AS")
    }

    fn object_name(&mut self) -> Option<()> {
        self.name()?;
        if self.takes_char('.')? {
            self.name()?;
        }
        Some(())
    }

    fn parameters(&mut self, allow_output: bool) -> Option<()> {
        loop {
            if self.peek_char()? != '@' {
                return None;
            }
            self.word()?;
            self.takes("AS")?;
            self.data_type()?;
            if allow_output && !self.takes("OUTPUT")? {
                self.takes("OUT")?;
            }
            if !self.takes_char(',')? {
                return Some(());
            }
        }
    }

    fn data_type(&mut self) -> Option<()> {
        let name = self.name()?.to_uppercase();
        if !BUILT_IN_TYPES.contains(&name.as_str()) {
            return None;
        }
        if self.takes_char('(')? {
            self.word()?;
            if self.takes_char(',')? {
                self.word()?;
            }
            self.expect_char(')')?;
        }
        Some(())
    }

    fn execute_as_owner(&mut self) -> Option<()> {
        if self.takes("WITH")? {
            if !self.takes("EXECUTE")? {
                self.expect("EXEC")?;
            }
            self.expect("AS")?;
            self.expect("OWNER")?;
        }
        Some(())
    }

    /// Stops the read at a comment with words in it, which a rebuilt header would drop.
    fn skip_gap(&mut self) -> Option<()> {
        while let Some(c) = self.chars.get(self.at) {
            if c.is_whitespace() {
                self.at += 1;
                continue;
            }
            let Some(end) = skip_comment(&self.chars, self.at) else {
                break;
            };
            if self.chars[self.at..end].iter().any(|c| c.is_alphanumeric()) {
                return None;
            }
            self.at = end;
        }
        Some(())
    }

    fn peek_char(&mut self) -> Option<char> {
        self.skip_gap()?;
        self.chars.get(self.at).copied()
    }

    fn takes_char(&mut self, expected: char) -> Option<bool> {
        let found = self.peek_char()? == expected;
        if found {
            self.at += 1;
        }
        Some(found)
    }

    fn expect_char(&mut self, expected: char) -> Option<()> {
        self.takes_char(expected)?.then_some(())
    }

    fn word_end(&self) -> usize {
        self.chars[self.at..]
            .iter()
            .position(|c| !(c.is_alphanumeric() || matches!(c, '_' | '@' | '#' | '$')))
            .map_or(self.chars.len(), |length| self.at + length)
    }

    fn word(&mut self) -> Option<String> {
        self.skip_gap()?;
        let end = self.word_end();
        let word: String = self.chars[self.at..end].iter().collect();
        self.at = end;
        (!word.is_empty()).then_some(word)
    }

    /// A bare, bracketed or quoted name, without its delimiters.
    fn name(&mut self) -> Option<String> {
        self.skip_gap()?;
        let delimited =
            skip_bracket(&self.chars, self.at).or_else(|| skip_quoted_ident(&self.chars, self.at));
        let Some(end) = delimited else {
            return self.word();
        };
        let name = self.chars.get(self.at + 1..end - 1)?.iter().collect();
        self.at = end;
        Some(name)
    }

    fn takes(&mut self, keyword: &str) -> Option<bool> {
        self.skip_gap()?;
        let end = self.word_end();
        let found = self.chars[self.at..end]
            .iter()
            .collect::<String>()
            .eq_ignore_ascii_case(keyword);
        if found {
            self.at = end;
        }
        Some(found)
    }

    fn expect(&mut self, keyword: &str) -> Option<()> {
        self.takes(keyword)?.then_some(())
    }
}

#[cfg(test)]
mod tests {
    use super::plain_body;

    fn assert_plain(definition: &str, body: &str) {
        assert_eq!(
            plain_body(definition).as_deref(),
            Some(body),
            "{definition}"
        );
    }

    fn assert_refused(definitions: &[&str]) {
        for definition in definitions {
            assert_eq!(plain_body(definition), None, "{definition}");
        }
    }

    #[test]
    fn a_view_keeps_only_its_query() {
        for header in [
            "CREATE VIEW dbo.v",
            "\r\nCREATE   VIEW v",
            "create or alter view [dbo] . [v]",
            "ALTER VIEW \"dbo\".\"v\"",
            "CREATE VIEW [odd ]] AS name]",
            "CREATE VIEW \"odd \"\" AS name\"",
            "CREATE VIEW dbo.visão",
            "/* ---- */ CREATE VIEW dbo.v --",
        ] {
            assert_plain(&format!("{header}\nAS\nSELECT 1 AS n\n"), "SELECT 1 AS n");
        }
        assert_plain(
            "CREATE VIEW v AS WITH x AS (SELECT 1 AS n) SELECT n FROM x WITH CHECK OPTION;",
            "WITH x AS (SELECT 1 AS n) SELECT n FROM x WITH CHECK OPTION;",
        );
        assert_plain("CREATE VIEW v AS(SELECT 1 AS n)", "(SELECT 1 AS n)");
        assert_plain(
            "CREATE VIEW v AS -- why\nSELECT 1 AS n",
            "-- why\nSELECT 1 AS n",
        );
    }

    #[test]
    fn a_procedure_keeps_only_its_statements() {
        for header in [
            "CREATE PROCEDURE dbo.p",
            "CREATE PROC p",
            "CREATE OR ALTER PROC p @a int, @b AS nvarchar(max) OUTPUT",
            "CREATE PROC p (@a [decimal](10, 2) OUT, @descrição sysname)",
            "CREATE PROC p WITH EXECUTE AS OWNER",
            "CREATE PROC p @a varchar(20) with exec as owner",
        ] {
            assert_plain(
                &format!("{header} AS SET NOCOUNT ON; SELECT 1"),
                "SET NOCOUNT ON; SELECT 1",
            );
        }
    }

    #[test]
    fn a_scalar_function_keeps_only_its_block() {
        for header in [
            "CREATE FUNCTION dbo.f() RETURNS int",
            "CREATE FUNCTION f(@n AS int, @m [varchar](10)) RETURNS decimal(10, 2)",
            "CREATE OR ALTER FUNCTION [f] (@n int) RETURNS [int] WITH EXECUTE AS OWNER",
        ] {
            assert_plain(
                &format!("{header}\nAS\nBEGIN RETURN 1 END"),
                "BEGIN RETURN 1 END",
            );
        }
    }

    #[test]
    fn options_the_form_has_no_field_for_are_refused() {
        assert_refused(&[
            "CREATE VIEW v (a, b) AS SELECT 1, 2",
            "CREATE VIEW v WITH SCHEMABINDING AS SELECT 1 AS n",
            "CREATE VIEW v WITH ENCRYPTION AS SELECT 1 AS n",
            "CREATE VIEW v WITH VIEW_METADATA AS SELECT 1 AS n",
            "CREATE VIEW v WITH EXECUTE AS OWNER AS SELECT 1 AS n",
            "CREATE PROC p WITH RECOMPILE AS SELECT 1",
            "CREATE PROC p WITH ENCRYPTION AS SELECT 1",
            "CREATE PROC p WITH EXECUTE AS OWNER, RECOMPILE AS SELECT 1",
            "CREATE PROC p WITH NATIVE_COMPILATION, SCHEMABINDING AS BEGIN ATOMIC WITH (LANGUAGE = N'x') SELECT 1 END",
            "CREATE PROC p WITH EXECUTE AS CALLER AS SELECT 1",
            "CREATE PROC p WITH EXECUTE AS SELF AS SELECT 1",
            "CREATE PROC p WITH EXECUTE AS 'x AS y' AS SELECT 1",
            "CREATE PROC p FOR REPLICATION AS SELECT 1",
            "CREATE PROC p WITH EXECUTE AS OWNER FOR REPLICATION AS SELECT 1",
            "CREATE PROC p;2 AS SELECT 1",
            "CREATE FUNCTION f() RETURNS int WITH SCHEMABINDING AS BEGIN RETURN 1 END",
            "CREATE FUNCTION f() RETURNS int WITH RETURNS NULL ON NULL INPUT AS BEGIN RETURN 1 END",
            "CREATE FUNCTION f() RETURNS TABLE AS RETURN (SELECT 1 AS n)",
            "CREATE FUNCTION f() RETURNS @r TABLE (n int) AS BEGIN RETURN END",
        ]);
    }

    #[test]
    fn parameters_the_catalog_does_not_describe_in_full_are_refused() {
        assert_refused(&[
            "CREATE PROC p @c CURSOR VARYING OUTPUT AS SELECT 1",
            "CREATE PROC p @t dbo.ids READONLY AS SELECT 1",
            "CREATE PROC p @t int READONLY AS SELECT 1",
            "CREATE PROC p @a int = 5 AS SELECT 1",
            "CREATE PROC p @a varchar(20) = 'x AS y' AS SELECT 1",
            "CREATE PROC p @a dbo.email AS SELECT 1",
            "CREATE PROC p @a email AS SELECT 1",
            "CREATE PROC p @a xml(dbo.shapes) AS SELECT 1",
            "CREATE PROC p @a int NOT NULL AS SELECT 1",
            "CREATE FUNCTION f(@a int OUTPUT) RETURNS int AS BEGIN RETURN 1 END",
            "CREATE FUNCTION f() RETURNS dbo.email AS BEGIN RETURN 1 END",
        ]);
    }

    #[test]
    fn a_comment_in_the_header_is_refused() {
        assert_refused(&[
            "-- Owner: billing\nCREATE VIEW v AS SELECT 1 AS n",
            "/* outer /* inner */ AS */ CREATE VIEW v AS SELECT 1 AS n",
            "CREATE VIEW v -- used AS a report\nAS SELECT 1 AS n",
            "CREATE PROC p @a int /* AS */ AS SELECT 1",
        ]);
    }

    #[test]
    fn text_that_is_not_a_known_header_is_refused() {
        assert_refused(&[
            "",
            "SELECT 1 AS n",
            "CREATE TRIGGER t ON dbo.users AFTER INSERT AS SELECT 1",
            "CREATE TABLE t (n int)",
            "CREATE VIEW v",
            "CREATE VIEW [v AS SELECT 1",
            "CREATE PROC p @a int, AS SELECT 1",
            "CREATE PROC p (@a int AS SELECT 1",
            "CREATE PROC p @a AS SELECT 1",
            "CREATE FUNCTION f RETURNS int AS BEGIN RETURN 1 END",
        ]);
    }
}
