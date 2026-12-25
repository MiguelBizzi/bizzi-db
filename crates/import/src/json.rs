use std::{collections::HashMap, fmt, ops::Range};

use serde::{
    de::{MapAccess, Visitor},
    Deserialize, Deserializer,
};
use serde_json::value::RawValue;

use crate::{
    ImportCell, ImportError, ImportErrorCode, ImportRow, MAX_IMPORT_COLUMNS, MAX_IMPORT_ROWS,
};

struct Record {
    range: Range<usize>,
    line: usize,
}

pub(crate) struct JsonRecords {
    columns: HashMap<String, usize>,
    records: Vec<Record>,
}

/// An object's entries in document order, which a `serde_json::Map` would lose.
struct Entries<'a>(Vec<(String, &'a RawValue)>);

impl<'de> Deserialize<'de> for Entries<'de> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct EntriesVisitor;

        impl<'de> Visitor<'de> for EntriesVisitor {
            type Value = Entries<'de>;

            fn expecting(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
                formatter.write_str("an object")
            }

            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
                let mut entries = Vec::new();
                while let Some(entry) = map.next_entry()? {
                    entries.push(entry);
                }
                Ok(Entries(entries))
            }
        }

        deserializer.deserialize_map(EntriesVisitor)
    }
}

fn newlines(text: &str) -> usize {
    text.bytes().filter(|&byte| byte == b'\n').count()
}

fn syntax_error(text: &str, error: &serde_json::Error) -> ImportError {
    let line = if error.is_eof() {
        // Trailing line breaks would otherwise be blamed for a record cut short before them.
        1 + newlines(text.trim_end())
    } else {
        error.line()
    };
    ImportError {
        code: ImportErrorCode::Syntax,
        line: Some(line),
    }
}

struct Collector<'a> {
    text: &'a str,
    offset: usize,
    line: usize,
    columns: Vec<String>,
    parsed: JsonRecords,
}

impl<'a> Collector<'a> {
    fn new(text: &'a str) -> Self {
        Self {
            text,
            offset: 0,
            line: 1,
            columns: Vec::new(),
            parsed: JsonRecords {
                columns: HashMap::new(),
                records: Vec::new(),
            },
        }
    }

    /// `value` must borrow from the text, after every value pushed before it.
    fn push(&mut self, value: &'a RawValue) -> Result<(), ImportError> {
        if self.parsed.records.len() == MAX_IMPORT_ROWS {
            return Err(ImportErrorCode::TooManyRows.into());
        }
        let record = value.get();
        let start = record.as_ptr() as usize - self.text.as_ptr() as usize;
        self.line += newlines(&self.text[self.offset..start]);
        self.offset = start;
        if !record.starts_with('{') {
            return Err(ImportError {
                code: ImportErrorCode::NotObject,
                line: Some(self.line),
            });
        }
        let line = self.line;
        let invalid = |error: serde_json::Error| ImportError {
            code: ImportErrorCode::Syntax,
            line: Some(line + error.line() - 1),
        };
        let Entries(entries) = serde_json::from_str(record).map_err(invalid)?;
        for (name, value) in entries {
            // Borrowing a `RawValue` does not check surrogate pairs, so `rows` could fail later.
            if value.get().starts_with('"') && value.get().contains('\\') {
                serde_json::from_str::<String>(value.get()).map_err(invalid)?;
            }
            if !self.parsed.columns.contains_key(&name) {
                if self.columns.len() == MAX_IMPORT_COLUMNS {
                    return Err(ImportErrorCode::TooManyColumns.into());
                }
                self.parsed.columns.insert(name.clone(), self.columns.len());
                self.columns.push(name);
            }
        }
        self.parsed.records.push(Record {
            range: start..start + record.len(),
            line,
        });
        Ok(())
    }
}

/// Reads a top-level array, or objects one after another (NDJSON or a single object).
pub(crate) fn parse(text: &str) -> Result<(Vec<String>, JsonRecords), ImportError> {
    let mut collector = Collector::new(text);
    if text.trim_start().starts_with('[') {
        let values: Vec<&RawValue> =
            serde_json::from_str(text).map_err(|error| syntax_error(text, &error))?;
        for value in values {
            collector.push(value)?;
        }
    } else {
        for value in serde_json::Deserializer::from_str(text).into_iter::<&RawValue>() {
            collector.push(value.map_err(|error| syntax_error(text, &error))?)?;
        }
    }
    Ok((collector.columns, collector.parsed))
}

fn cell(value: &RawValue) -> ImportCell {
    let source = value.get();
    match source.as_bytes()[0] {
        b'n' => ImportCell::Null,
        b't' => ImportCell::Bool(true),
        b'f' => ImportCell::Bool(false),
        b'"' => {
            ImportCell::Text(serde_json::from_str(source).expect("strings were checked by parse"))
        }
        b'{' | b'[' => ImportCell::Json {
            json: source.to_owned(),
        },
        _ => ImportCell::Number {
            number: source.to_owned(),
        },
    }
}

impl JsonRecords {
    pub(crate) fn len(&self) -> usize {
        self.records.len()
    }

    pub(crate) fn rows(&self, text: &str, offset: usize, limit: usize) -> Vec<ImportRow> {
        self.records
            .iter()
            .skip(offset)
            .take(limit)
            .map(|record| {
                let raw = &text[record.range.clone()];
                let Entries(entries) =
                    serde_json::from_str(raw).expect("records were checked by parse");
                let mut cells = vec![ImportCell::Missing { missing: true }; self.columns.len()];
                for (name, value) in entries {
                    cells[self.columns[&name]] = cell(value);
                }
                ImportRow {
                    line: record.line,
                    cells,
                    raw: Some(raw.to_owned()),
                    extra_cells: false,
                    stray_quote: false,
                }
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use crate::{
        ImportCell, ImportError, ImportErrorCode, ImportFormat, ImportOptions, ParsedImport,
        MAX_IMPORT_COLUMNS, MAX_IMPORT_ROWS,
    };

    const DETECT: ImportOptions = ImportOptions {
        format: None,
        encoding: None,
        delimiter: None,
        has_header: true,
    };

    fn parse_as(file_name: &str, text: &str) -> ParsedImport {
        ParsedImport::parse(file_name, text.as_bytes(), &DETECT)
            .ok()
            .unwrap()
    }

    fn parse(text: &str) -> ParsedImport {
        parse_as("a.json", text)
    }

    fn error(text: &str) -> ImportError {
        ParsedImport::parse("a.json", text.as_bytes(), &DETECT)
            .err()
            .unwrap()
    }

    fn at(code: ImportErrorCode, line: usize) -> ImportError {
        ImportError {
            code,
            line: Some(line),
        }
    }

    fn text(value: &str) -> ImportCell {
        ImportCell::Text(value.into())
    }

    fn number(digits: &str) -> ImportCell {
        ImportCell::Number {
            number: digits.into(),
        }
    }

    const MISSING: ImportCell = ImportCell::Missing { missing: true };

    fn lines(parsed: &ParsedImport) -> Vec<usize> {
        parsed.rows(0, 10).iter().map(|row| row.line).collect()
    }

    #[test]
    fn array_and_ndjson_give_the_same_rows() {
        let array = parse(r#"[{"a":1},{"a":2}]"#);
        let ndjson = parse("{\"a\":1}\n{\"a\":2}\n");
        assert_eq!(array.summary.row_count, 2);
        assert_eq!(ndjson.summary.row_count, 2);
        for (left, right) in array.rows(0, 10).iter().zip(ndjson.rows(0, 10)) {
            assert_eq!(left.cells, right.cells);
            assert_eq!(left.raw, right.raw);
            assert!(!left.extra_cells);
        }
        assert_eq!(array.summary.format, ImportFormat::Json);
        assert_eq!(array.summary.delimiter, None);
    }

    #[test]
    fn one_pretty_printed_object_is_one_row() {
        assert_eq!(parse("{\n  \"a\": 1\n}").summary.row_count, 1);
    }

    #[test]
    fn columns_are_the_union_in_first_seen_order() {
        let parsed = parse("{\"b\":1}\n{\"a\":2,\"b\":3}");
        assert_eq!(parsed.summary.columns, ["b", "a"]);
        let rows = parsed.rows(0, 10);
        assert_eq!(rows[0].cells, [number("1"), MISSING]);
        assert_eq!(rows[1].cells, [number("3"), number("2")]);
    }

    #[test]
    fn the_last_duplicate_key_wins() {
        let parsed = parse(r#"{"a":1,"b":2,"a":3}"#);
        assert_eq!(parsed.summary.columns, ["a", "b"]);
        assert_eq!(parsed.rows(0, 1)[0].cells, [number("3"), number("2")]);
    }

    #[test]
    fn numbers_keep_their_digits() {
        let parsed = parse(r#"{"n":9007199254740993,"d":1.10,"e":-1E+400}"#);
        assert_eq!(
            parsed.rows(0, 1)[0].cells,
            [
                number("9007199254740993"),
                number("1.10"),
                number("-1E+400")
            ]
        );
    }

    #[test]
    fn a_string_of_digits_stays_text() {
        let parsed = parse(r#"{"s":"123","n":123}"#);
        assert_eq!(parsed.rows(0, 1)[0].cells, [text("123"), number("123")]);
    }

    #[test]
    fn strings_and_keys_are_unescaped() {
        let parsed = parse(r#"{"a\u0041":"x\n\"y\" \ud83d\ude00","p":"\\x41"}"#);
        assert_eq!(parsed.summary.columns, ["aA", "p"]);
        assert_eq!(
            parsed.rows(0, 1)[0].cells,
            [text("x\n\"y\" \u{1f600}"), text("\\x41")]
        );
    }

    #[test]
    fn a_lone_surrogate_is_refused_before_any_page() {
        assert_eq!(
            error("{\"a\":1}\n{\"a\":\"\\ud800\"}"),
            at(ImportErrorCode::Syntax, 2)
        );
        assert_eq!(error("[\n{\"\\ud800\":1}]"), at(ImportErrorCode::Syntax, 2));
    }

    #[test]
    fn null_missing_bool_and_nested_differ() {
        let parsed =
            parse("{\"a\":null,\"b\":true,\"c\":[1,{\"x\":2}]}\n{\"b\":false,\"c\":{ \"y\" : 1 }}");
        let rows = parsed.rows(0, 10);
        assert_eq!(
            rows[0].cells,
            [
                ImportCell::Null,
                ImportCell::Bool(true),
                ImportCell::Json {
                    json: "[1,{\"x\":2}]".into()
                },
            ]
        );
        assert_eq!(
            rows[1].cells,
            [
                MISSING,
                ImportCell::Bool(false),
                ImportCell::Json {
                    json: "{ \"y\" : 1 }".into()
                },
            ]
        );
    }

    #[test]
    fn raw_keeps_the_record_text() {
        let record = "{\"_id\":{\"$oid\":\"64b7f0c2a1\"}, \"10\":1,\n\"2\":2}";
        let parsed = parse(&format!("[\n  {record}\n]"));
        assert_eq!(parsed.summary.columns, ["_id", "10", "2"]);
        assert_eq!(parsed.rows(0, 1)[0].raw.as_deref(), Some(record));
    }

    #[test]
    fn lines_name_where_each_record_starts() {
        assert_eq!(
            lines(&parse("[\n{\n\"a\":1\n},\n\n{\"a\":2},{\"a\":3}\n]")),
            [2, 6, 6]
        );
        assert_eq!(
            lines(&parse("\r\n{\"a\":1}\r\n\r\n{\n\"a\":2}\r\n")),
            [2, 4]
        );
    }

    #[test]
    fn bad_line_is_named() {
        for input in ["{\"a\":1}\n{\"a\":", "{\"a\":1}\n{\"a\":\n\n"] {
            assert_eq!(error(input), at(ImportErrorCode::Syntax, 2));
        }
        assert_eq!(
            error("{\"a\":1}\n{\"a\":x}\n"),
            at(ImportErrorCode::Syntax, 2)
        );
        assert_eq!(
            error("[{\"a\":1},\n{\"a\":2},\n]"),
            at(ImportErrorCode::Syntax, 3)
        );
        assert_eq!(error("[{\"a\":1}]\nx"), at(ImportErrorCode::Syntax, 2));
    }

    #[test]
    fn scalars_are_not_rows() {
        assert_eq!(error("[1,2]"), at(ImportErrorCode::NotObject, 1));
        assert_eq!(error("{\"a\":1}\n\"x\""), at(ImportErrorCode::NotObject, 2));
        assert_eq!(
            error("[{\"a\":1},\n[1]]"),
            at(ImportErrorCode::NotObject, 2)
        );
    }

    #[test]
    fn nothing_to_import_is_empty() {
        for input in ["[]", " [\n] ", "", " \r\n\t\n"] {
            assert_eq!(error(input).code, ImportErrorCode::Empty);
        }
    }

    #[test]
    fn row_limit() {
        let full = "{}\n".repeat(MAX_IMPORT_ROWS);
        assert_eq!(parse(&full).summary.row_count, MAX_IMPORT_ROWS);
        assert_eq!(
            error(&format!("{full}{{}}")).code,
            ImportErrorCode::TooManyRows
        );
        let array = format!("[{}{{}}]", "{},".repeat(MAX_IMPORT_ROWS));
        assert_eq!(error(&array).code, ImportErrorCode::TooManyRows);
    }

    #[test]
    fn column_limit_counts_the_union_of_keys() {
        let lines =
            |count: usize| -> String { (0..count).map(|n| format!("{{\"k{n}\":1}}\n")).collect() };
        let parsed = parse(&lines(MAX_IMPORT_COLUMNS));
        assert_eq!(parsed.summary.columns.len(), MAX_IMPORT_COLUMNS);
        assert_eq!(
            error(&lines(MAX_IMPORT_COLUMNS + 1)).code,
            ImportErrorCode::TooManyColumns
        );
    }

    #[test]
    fn rows_page_from_the_middle() {
        let body: String = (1..=2500).map(|n| format!("{{\"n\":{n}}}\n")).collect();
        let parsed = parse(&body);
        let rows = parsed.rows(2400, 1000);
        assert_eq!(rows.len(), 100);
        assert_eq!(rows[0].cells, [number("2401")]);
        assert_eq!(rows[0].line, 2401);
        assert!(parsed.rows(usize::MAX, usize::MAX).is_empty());
    }

    #[test]
    fn format_comes_from_extension_then_content() {
        let format = |name, text| parse_as(name, text).summary.format;
        assert_eq!(format("data.txt", "\n [{\"a\":1}]"), ImportFormat::Json);
        assert_eq!(format("data", "{\"a\":1}"), ImportFormat::Json);
        assert_eq!(format("data.csv", "[{\"a\":1}]\nx"), ImportFormat::Csv);
        assert_eq!(format("data.TSV", "{\"a\":1}\n{}"), ImportFormat::Csv);
        assert_eq!(format("data.txt", "a,b\n1,2"), ImportFormat::Csv);
        for name in ["a.json", "a.NDJSON", "a.jsonl"] {
            assert_eq!(format(name, "{\"a\":1}"), ImportFormat::Json);
        }
    }

    #[test]
    fn text_that_only_looks_like_json_is_csv() {
        for input in ["[id],name\n1,x", "{a},b\n1,2", "[1],[2]\n3,4"] {
            let parsed = parse_as("data.txt", input);
            assert_eq!(parsed.summary.format, ImportFormat::Csv);
            assert_eq!(parsed.summary.delimiter, Some(','));
        }
        assert_eq!(
            ParsedImport::parse("data.txt", b"[]", &DETECT)
                .err()
                .unwrap()
                .code,
            ImportErrorCode::Empty
        );
    }

    #[test]
    fn a_forced_format_wins_over_the_extension() {
        let options = ImportOptions {
            format: Some(ImportFormat::Json),
            ..DETECT
        };
        let parsed = ParsedImport::parse("a.csv", b"{\"a\":1}", &options)
            .ok()
            .unwrap();
        assert_eq!(parsed.summary.format, ImportFormat::Json);
    }
}
