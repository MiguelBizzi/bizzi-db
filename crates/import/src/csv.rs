use std::{
    borrow::Cow,
    collections::{HashMap, HashSet},
};

use crate::{
    ImportCell, ImportError, ImportErrorCode, ImportOptions, ImportRow, MAX_IMPORT_COLUMNS,
    MAX_IMPORT_ROWS,
};

const CANDIDATES: [u8; 4] = *b",;\t|";
const DETECTION_RECORDS: usize = 20;

struct Record {
    start: usize,
    end: usize,
    line: usize,
    stray_quote: bool,
}

pub(crate) struct CsvRecords {
    delimiter: u8,
    records: Vec<Record>,
}

/// Yields each non-blank record, or the line of a quote that is never closed.
struct Scanner<'a> {
    bytes: &'a [u8],
    delimiter: u8,
    position: usize,
    line: usize,
}

impl<'a> Scanner<'a> {
    fn new(text: &'a str, delimiter: u8) -> Self {
        Self {
            bytes: text.as_bytes(),
            delimiter,
            position: 0,
            line: 1,
        }
    }

    fn at_line_break(&self) -> bool {
        match self.bytes[self.position] {
            b'\n' => true,
            b'\r' => self.bytes.get(self.position + 1) != Some(&b'\n'),
            _ => false,
        }
    }

    fn skip_quoted(&mut self) -> Result<(), usize> {
        let opened_on = self.line;
        self.position += 1;
        while self.position < self.bytes.len() {
            if self.bytes[self.position] == b'"' {
                self.position += 1;
                if self.bytes.get(self.position) != Some(&b'"') {
                    return Ok(());
                }
            } else if self.at_line_break() {
                self.line += 1;
            }
            self.position += 1;
        }
        Err(opened_on)
    }

    fn record(&mut self) -> Result<Record, usize> {
        let (start, line) = (self.position, self.line);
        let mut field_start = true;
        let mut stray_quote = false;
        while let Some(&byte) = self.bytes.get(self.position) {
            if byte == b'"' && field_start {
                self.skip_quoted()?;
                field_start = false;
                stray_quote |= self
                    .bytes
                    .get(self.position)
                    .is_some_and(|&next| next != self.delimiter && !matches!(next, b'\r' | b'\n'));
                continue;
            }
            if byte == b'\n' || byte == b'\r' {
                let end = self.position;
                self.position += if self.at_line_break() { 1 } else { 2 };
                self.line += 1;
                return Ok(Record {
                    start,
                    end,
                    line,
                    stray_quote,
                });
            }
            field_start = byte == self.delimiter;
            self.position += 1;
        }
        Ok(Record {
            start,
            end: self.position,
            line,
            stray_quote,
        })
    }
}

impl Iterator for Scanner<'_> {
    type Item = Result<Record, usize>;

    fn next(&mut self) -> Option<Self::Item> {
        while self.position < self.bytes.len() {
            match self.record() {
                Ok(record) if record.start == record.end => {}
                record => return Some(record),
            }
        }
        None
    }
}

/// `record` must come from the scanner, so that any opening quote has a closing one.
fn fields(record: &str, delimiter: u8) -> impl Iterator<Item = Cow<'_, str>> {
    let delimiter = char::from(delimiter);
    let mut rest = Some(record);
    std::iter::from_fn(move || {
        let text = rest?;
        let (quoted, unquoted) = match text.strip_prefix('"') {
            Some(inner) => split_quoted(inner),
            None => (None, text),
        };
        let (tail, next) = match unquoted.split_once(delimiter) {
            Some((tail, next)) => (tail, Some(next)),
            None => (unquoted, None),
        };
        rest = next;
        Some(match quoted {
            None => Cow::Borrowed(tail),
            Some(value) if tail.is_empty() => value,
            Some(value) => Cow::Owned(value.into_owned() + tail),
        })
    })
}

/// Splits the text after an opening quote into the unescaped value and what follows the closing one.
fn split_quoted(inner: &str) -> (Option<Cow<'_, str>>, &str) {
    let bytes = inner.as_bytes();
    let mut close = 0;
    let mut escaped = false;
    while close < bytes.len() {
        if bytes[close] == b'"' {
            if bytes.get(close + 1) != Some(&b'"') {
                break;
            }
            escaped = true;
            close += 1;
        }
        close += 1;
    }
    let value = &inner[..close];
    let value = if escaped {
        Cow::Owned(value.replace("\"\"", "\""))
    } else {
        Cow::Borrowed(value)
    };
    (Some(value), inner.get(close + 1..).unwrap_or_default())
}

/// The candidate that splits the most sampled records into the same number of columns, then the one
/// with more columns. At least half of the records must agree, so a few ragged ones do not matter.
fn detect_delimiter(text: &str) -> u8 {
    let mut best = ((0, 0), b',');
    for delimiter in CANDIDATES {
        let mut records = 0;
        let mut agreeing: HashMap<usize, usize> = HashMap::new();
        for record in Scanner::new(text, delimiter)
            .map_while(Result::ok)
            .take(DETECTION_RECORDS)
        {
            records += 1;
            let columns = fields(&text[record.start..record.end], delimiter).count();
            *agreeing.entry(columns).or_default() += 1;
        }
        let score = agreeing
            .into_iter()
            .filter(|&(columns, count)| columns > 1 && count * 2 >= records)
            .map(|(columns, count)| (count, columns))
            .max();
        if score.is_some_and(|score| score > best.0) {
            best = (score.unwrap_or_default(), delimiter);
        }
    }
    best.1
}

fn delimiter_for(file_name: &str, text: &str, forced: Option<char>) -> Result<u8, ImportError> {
    if let Some(forced) = forced {
        return u8::try_from(forced)
            .ok()
            .filter(|byte| byte.is_ascii() && !matches!(byte, b'"' | b'\r' | b'\n'))
            .ok_or_else(|| ImportErrorCode::Syntax.into());
    }
    let is_tsv = std::path::Path::new(file_name)
        .extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("tsv"));
    Ok(if is_tsv {
        b'\t'
    } else {
        detect_delimiter(text)
    })
}

fn unique_names(fields: impl Iterator<Item = String>) -> Vec<String> {
    let mut taken = HashSet::new();
    let mut next_suffix = HashMap::new();
    fields
        .enumerate()
        .map(|(index, field)| {
            let base = if field.trim().is_empty() {
                format!("Column {}", index + 1)
            } else {
                field
            };
            let mut name = base.clone();
            while !taken.insert(name.clone()) {
                let suffix = next_suffix.entry(base.clone()).or_insert(2);
                name = format!("{base} ({suffix})");
                *suffix += 1;
            }
            name
        })
        .collect()
}

pub(crate) fn parse(
    file_name: &str,
    text: &str,
    options: &ImportOptions,
) -> Result<(Vec<String>, CsvRecords), ImportError> {
    let delimiter = delimiter_for(file_name, text, options.delimiter)?;
    let mut scanner = Scanner::new(text, delimiter).map(|record| {
        record.map_err(|line| ImportError {
            code: ImportErrorCode::UnclosedQuote,
            line: Some(line),
        })
    });
    let first = scanner
        .next()
        .ok_or(ImportError::from(ImportErrorCode::Empty))??;
    let first_record = &text[first.start..first.end];
    if fields(first_record, delimiter)
        .nth(MAX_IMPORT_COLUMNS)
        .is_some()
    {
        return Err(ImportErrorCode::TooManyColumns.into());
    }
    let first_fields = fields(first_record, delimiter);
    let mut records = Vec::new();
    let columns = if options.has_header {
        unique_names(first_fields.map(Cow::into_owned))
    } else {
        let columns = unique_names(first_fields.map(|_| String::new()));
        records.push(first);
        columns
    };
    for record in scanner {
        if records.len() == MAX_IMPORT_ROWS {
            return Err(ImportErrorCode::TooManyRows.into());
        }
        records.push(record?);
    }
    Ok((columns, CsvRecords { delimiter, records }))
}

impl CsvRecords {
    pub(crate) fn len(&self) -> usize {
        self.records.len()
    }

    pub(crate) fn delimiter(&self) -> char {
        char::from(self.delimiter)
    }

    pub(crate) fn rows(
        &self,
        text: &str,
        width: usize,
        offset: usize,
        limit: usize,
    ) -> Vec<ImportRow> {
        self.records
            .iter()
            .skip(offset)
            .take(limit)
            .map(|record| {
                let mut values = fields(&text[record.start..record.end], self.delimiter);
                let mut cells: Vec<ImportCell> = values
                    .by_ref()
                    .take(width)
                    .map(|value| ImportCell::Text(value.into_owned()))
                    .collect();
                cells.resize(width, ImportCell::Missing { missing: true });
                ImportRow {
                    line: record.line,
                    cells,
                    raw: None,
                    extra_cells: values.next().is_some(),
                    stray_quote: record.stray_quote,
                }
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use crate::{
        ImportCell, ImportError, ImportErrorCode, ImportFormat, ImportOptions, ParsedImport,
        MAX_IMPORT_BYTES, MAX_IMPORT_COLUMNS, MAX_IMPORT_ROWS,
    };

    const HEADER: ImportOptions = ImportOptions {
        format: None,
        encoding: None,
        delimiter: None,
        has_header: true,
    };

    fn parse(text: &str) -> ParsedImport {
        ParsedImport::parse("a.csv", text.as_bytes(), &HEADER)
            .ok()
            .unwrap()
    }

    fn error(bytes: &[u8]) -> ImportError {
        ParsedImport::parse("a.csv", bytes, &HEADER).err().unwrap()
    }

    fn text(value: &str) -> ImportCell {
        ImportCell::Text(value.into())
    }

    #[test]
    fn quotes_newlines_and_escapes() {
        let parsed = parse("id,note\r\n1,\"a \"\"b\"\",\nc\"\r\n2,x");
        let rows = parsed.rows(0, 10);
        assert_eq!(parsed.summary.row_count, 2);
        assert_eq!(rows[0].cells, [text("1"), text("a \"b\",\nc")]);
        assert_eq!((rows[0].line, rows[1].line), (2, 4));
    }

    #[test]
    fn detects_semicolon_with_commas_inside() {
        let parsed = parse("nome;valor\nAna;1,5\nBia;2,5");
        assert_eq!(parsed.summary.delimiter, Some(';'));
        assert_eq!(parsed.summary.columns, ["nome", "valor"]);
        assert_eq!(parsed.rows(0, 1)[0].cells, [text("Ana"), text("1,5")]);
    }

    #[test]
    fn detects_tabs_and_pipes_and_defaults_to_comma() {
        assert_eq!(parse("a\tb\n1\t2").summary.delimiter, Some('\t'));
        assert_eq!(parse("a|b\n1|2").summary.delimiter, Some('|'));
        assert_eq!(parse("a\n1").summary.delimiter, Some(','));
    }

    #[test]
    fn tsv_files_start_at_tab() {
        let parsed = ParsedImport::parse("A.TSV", b"a,b\tc\n1,2\t3", &HEADER)
            .ok()
            .unwrap();
        assert_eq!(parsed.summary.delimiter, Some('\t'));
        assert_eq!(parsed.summary.columns, ["a,b", "c"]);
    }

    #[test]
    fn forced_delimiter_wins() {
        let options = ImportOptions {
            delimiter: Some(';'),
            ..HEADER
        };
        let parsed = ParsedImport::parse("a.csv", b"a,b;c\n1,2;3", &options)
            .ok()
            .unwrap();
        assert_eq!(parsed.summary.format, ImportFormat::Csv);
        assert_eq!(parsed.summary.columns, ["a,b", "c"]);
    }

    #[test]
    fn a_quote_or_line_break_is_not_a_delimiter() {
        for delimiter in ['"', '\n', '\r', '§'] {
            let options = ImportOptions {
                delimiter: Some(delimiter),
                ..HEADER
            };
            let result = ParsedImport::parse("a.csv", b"a\n1", &options);
            assert_eq!(result.err().unwrap().code, ImportErrorCode::Syntax);
        }
    }

    #[test]
    fn unclosed_quote_names_its_line() {
        assert_eq!(
            error(b"a,b\n1,\"x\n2,y\n"),
            ImportError {
                code: ImportErrorCode::UnclosedQuote,
                line: Some(2),
            }
        );
        assert_eq!(error(b"a,b\n\"p\nq\",\"x\n").line, Some(3));
    }

    #[test]
    fn quotes_inside_an_unquoted_field_are_literal() {
        let row = parse("a,b\n5\" nail,y").rows(0, 1).remove(0);
        assert_eq!(row.cells, [text("5\" nail"), text("y")]);
        assert!(!row.stray_quote);
    }

    #[test]
    fn text_after_a_closing_quote_marks_its_row() {
        let rows = parse("a,b\n1,\"x\"y\n2,\"a \"\"b\"\"\"\n3,\"\"").rows(0, 10);
        assert_eq!(rows[0].cells, [text("1"), text("xy")]);
        assert!(rows[0].stray_quote);
        assert_eq!(rows[1].cells, [text("2"), text("a \"b\"")]);
        assert!(!rows[1].stray_quote && !rows[2].stray_quote);
    }

    #[test]
    fn a_quote_that_joins_two_lines_marks_the_joined_row() {
        let parsed = parse("id,note\n1,\"abc\n2,\"def\"\n3,x");
        let rows = parsed.rows(0, 10);
        assert_eq!(parsed.summary.row_count, 2);
        assert_eq!(rows[0].line, 2);
        assert!(rows[0].stray_quote);
        assert!(!rows[1].stray_quote);
    }

    #[test]
    fn a_stray_quote_past_the_last_column_marks_its_row() {
        assert!(parse("a\n1,\"x\"y").rows(0, 1)[0].stray_quote);
    }

    #[test]
    fn a_ragged_row_does_not_defeat_detection() {
        assert_eq!(
            parse("a;b;c\n1;2;3\n4;5\n6;7;8").summary.delimiter,
            Some(';')
        );
        assert_eq!(
            parse("a\tb\n1\t2\nnote\n3\t4").summary.delimiter,
            Some('\t')
        );
        assert_eq!(parse("a;b;c\n1;2").summary.delimiter, Some(';'));
    }

    #[test]
    fn detection_prefers_agreement_then_more_columns_then_the_usual_order() {
        assert_eq!(parse("a;b,c\n1;2,3\n4;5").summary.delimiter, Some(';'));
        assert_eq!(parse("a,b|c|d\n1,2|3|4").summary.delimiter, Some('|'));
        assert_eq!(parse("a|b,c\n1|2,3").summary.delimiter, Some(','));
    }

    #[test]
    fn carriage_return_alone_ends_a_line() {
        let parsed = parse("a,b\r1,2\r3,4\r");
        assert_eq!(parsed.summary.row_count, 2);
        assert_eq!(parsed.rows(1, 1)[0].line, 3);
    }

    #[test]
    fn header_names_are_filled_and_unique() {
        assert_eq!(
            parse("id,,id\n1,2,3").summary.columns,
            ["id", "Column 2", "id (2)"]
        );
        assert_eq!(
            parse("id (2),id,id\n1,2,3").summary.columns,
            ["id (2)", "id", "id (3)"]
        );
    }

    #[test]
    fn no_header_numbers_the_columns() {
        let options = ImportOptions {
            has_header: false,
            ..HEADER
        };
        let parsed = ParsedImport::parse("a.csv", b"1,2", &options).ok().unwrap();
        assert_eq!(parsed.summary.columns, ["Column 1", "Column 2"]);
        assert_eq!(parsed.summary.row_count, 1);
        assert_eq!(parsed.rows(0, 1)[0].line, 1);
    }

    #[test]
    fn short_and_long_rows() {
        let rows = parse("a,b\n1\n1,2,3").rows(0, 10);
        assert_eq!(
            rows[0].cells,
            [text("1"), ImportCell::Missing { missing: true }]
        );
        assert!(!rows[0].extra_cells);
        assert_eq!(rows[1].cells, [text("1"), text("2")]);
        assert!(rows[1].extra_cells);
    }

    #[test]
    fn blank_lines_and_missing_final_newline() {
        let parsed = parse("a\n1\n\n2");
        assert_eq!(parsed.summary.row_count, 2);
        assert_eq!(parsed.rows(0, 10)[1].line, 4);
    }

    #[test]
    fn header_only_and_empty() {
        assert_eq!(error(b"a,b").code, ImportErrorCode::Empty);
        assert_eq!(error(b"").code, ImportErrorCode::Empty);
        assert_eq!(error(b"\n\n").code, ImportErrorCode::Empty);
    }

    #[test]
    fn limits() {
        assert_eq!(
            error(&vec![b'a'; MAX_IMPORT_BYTES + 1]).code,
            ImportErrorCode::TooLarge
        );
        let full = format!("a\n{}", "1\n".repeat(MAX_IMPORT_ROWS));
        assert_eq!(parse(&full).summary.row_count, MAX_IMPORT_ROWS);
        assert_eq!(
            error(format!("{full}1\n").as_bytes()).code,
            ImportErrorCode::TooManyRows
        );
    }

    #[test]
    fn column_limit() {
        let header = |count: usize| vec!["a"; count].join(",");
        let full = format!("{}\n1", header(MAX_IMPORT_COLUMNS));
        assert_eq!(parse(&full).summary.columns.len(), MAX_IMPORT_COLUMNS);
        let over = format!("{}\n1", header(MAX_IMPORT_COLUMNS + 1));
        assert_eq!(error(over.as_bytes()).code, ImportErrorCode::TooManyColumns);
        let options = ImportOptions {
            has_header: false,
            ..HEADER
        };
        let result = ParsedImport::parse("a.csv", over.as_bytes(), &options);
        assert_eq!(result.err().unwrap().code, ImportErrorCode::TooManyColumns);
    }

    #[test]
    fn rows_page_from_the_middle() {
        let body: String = (1..=2500).map(|n| format!("{n}\n")).collect();
        let parsed = parse(&format!("n\n{body}"));
        let rows = parsed.rows(2400, 1000);
        assert_eq!(rows.len(), 100);
        assert_eq!(rows[0].cells, [text("2401")]);
        assert!(parsed.rows(9999, 10).is_empty());
        assert!(parsed.rows(usize::MAX, usize::MAX).is_empty());
    }
}
