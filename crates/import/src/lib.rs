mod csv;
mod decode;
mod json;

use serde::{Deserialize, Serialize};

pub const MAX_IMPORT_BYTES: usize = 50 * 1024 * 1024;
pub const MAX_IMPORT_ROWS: usize = 100_000;
pub const MAX_IMPORT_COLUMNS: usize = 4096;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ImportFormat {
    Csv,
    Json,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ImportEncoding {
    #[serde(rename = "utf-8")]
    Utf8,
    #[serde(rename = "utf-16le")]
    Utf16Le,
    #[serde(rename = "utf-16be")]
    Utf16Be,
    #[serde(rename = "windows-1252")]
    Windows1252,
}

/// `None` means detect from the file.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportOptions {
    pub format: Option<ImportFormat>,
    pub encoding: Option<ImportEncoding>,
    pub delimiter: Option<char>,
    pub has_header: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportSummary {
    pub format: ImportFormat,
    pub encoding: ImportEncoding,
    pub delimiter: Option<char>,
    pub columns: Vec<String>,
    pub row_count: usize,
    pub replaced_characters: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ImportErrorCode {
    Empty,
    TooLarge,
    TooManyRows,
    TooManyColumns,
    Unreadable,
    UnclosedQuote,
    Syntax,
    NotObject,
}

/// Carries no text from the file: errors reach history and logs.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct ImportError {
    pub code: ImportErrorCode,
    /// 1-based.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line: Option<usize>,
}

impl From<ImportErrorCode> for ImportError {
    fn from(code: ImportErrorCode) -> Self {
        Self { code, line: None }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(untagged)]
pub enum ImportCell {
    Null,
    Bool(bool),
    Text(String),
    /// A JSON number, kept apart from a string of the same digits.
    Number {
        number: String,
    },
    Json {
        json: String,
    },
    /// The record has no value for this column; `missing` is always true.
    Missing {
        missing: bool,
    },
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportRow {
    pub line: usize,
    pub cells: Vec<ImportCell>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub raw: Option<String>,
    pub extra_cells: bool,
    /// Text follows a closing quote, as when an unclosed one takes in the next line.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub stray_quote: bool,
}

pub struct ParsedImport {
    pub summary: ImportSummary,
    text: String,
    records: Records,
}

enum Records {
    Csv(csv::CsvRecords),
    Json(json::JsonRecords),
}

type Parsed = (Vec<String>, Records);

fn parse_csv(file_name: &str, text: &str, options: &ImportOptions) -> Result<Parsed, ImportError> {
    let (columns, records) = csv::parse(file_name, text, options)?;
    Ok((columns, Records::Csv(records)))
}

fn parse_json(text: &str) -> Result<Parsed, ImportError> {
    let (columns, records) = json::parse(text)?;
    Ok((columns, Records::Json(records)))
}

fn format_from_extension(file_name: &str) -> Option<ImportFormat> {
    let extension = std::path::Path::new(file_name).extension()?.to_str()?;
    match extension.to_ascii_lowercase().as_str() {
        "csv" | "tsv" => Some(ImportFormat::Csv),
        "json" | "ndjson" | "jsonl" => Some(ImportFormat::Json),
        _ => None,
    }
}

/// CSV may also start with `{` or `[`, so those are JSON only when they parse as records.
fn parse_by_content(
    file_name: &str,
    text: &str,
    options: &ImportOptions,
) -> Result<Parsed, ImportError> {
    if text.trim_start().starts_with(['{', '[']) {
        match parse_json(text) {
            Err(ImportError {
                code: ImportErrorCode::Syntax | ImportErrorCode::NotObject,
                ..
            }) => {}
            result => return result,
        }
    }
    parse_csv(file_name, text, options)
}

impl ParsedImport {
    pub fn parse(
        file_name: &str,
        bytes: &[u8],
        options: &ImportOptions,
    ) -> Result<Self, ImportError> {
        if bytes.len() > MAX_IMPORT_BYTES {
            return Err(ImportErrorCode::TooLarge.into());
        }
        let decoded = decode::decode(bytes, options.encoding);
        let format = options.format.or_else(|| format_from_extension(file_name));
        let (columns, records) = match format {
            Some(ImportFormat::Csv) => parse_csv(file_name, &decoded.text, options)?,
            Some(ImportFormat::Json) => parse_json(&decoded.text)?,
            None => parse_by_content(file_name, &decoded.text, options)?,
        };
        let (format, row_count, delimiter) = match &records {
            Records::Csv(records) => (ImportFormat::Csv, records.len(), Some(records.delimiter())),
            Records::Json(records) => (ImportFormat::Json, records.len(), None),
        };
        if row_count == 0 {
            return Err(ImportErrorCode::Empty.into());
        }
        Ok(Self {
            summary: ImportSummary {
                format,
                encoding: decoded.encoding,
                delimiter,
                columns,
                row_count,
                replaced_characters: decoded.replaced_characters,
            },
            text: decoded.text,
            records,
        })
    }

    pub fn rows(&self, offset: usize, limit: usize) -> Vec<ImportRow> {
        match &self.records {
            Records::Csv(records) => {
                records.rows(&self.text, self.summary.columns.len(), offset, limit)
            }
            Records::Json(records) => records.rows(&self.text, offset, limit),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{from_value, json, to_value};

    #[test]
    fn options_accept_nulls_from_the_webview() {
        let options: ImportOptions = from_value(json!({
            "format": null, "encoding": null, "delimiter": null, "hasHeader": true
        }))
        .unwrap();
        assert_eq!(options.format, None);
        assert_eq!(options.encoding, None);
        assert_eq!(options.delimiter, None);
        assert!(options.has_header);

        let forced: ImportOptions = from_value(json!({
            "format": "json", "encoding": "utf-16be", "delimiter": "\t", "hasHeader": false
        }))
        .unwrap();
        assert_eq!(forced.format, Some(ImportFormat::Json));
        assert_eq!(forced.encoding, Some(ImportEncoding::Utf16Be));
        assert_eq!(forced.delimiter, Some('\t'));
    }

    #[test]
    fn summary_and_errors_use_the_typescript_shape() {
        let summary = ImportSummary {
            format: ImportFormat::Csv,
            encoding: ImportEncoding::Windows1252,
            delimiter: None,
            columns: vec!["a".into()],
            row_count: 1,
            replaced_characters: false,
        };
        assert_eq!(
            to_value(summary).unwrap(),
            json!({
                "format": "csv", "encoding": "windows-1252", "delimiter": null,
                "columns": ["a"], "rowCount": 1, "replacedCharacters": false
            })
        );
        let encodings = [
            ImportEncoding::Utf8,
            ImportEncoding::Utf16Le,
            ImportEncoding::Utf16Be,
        ];
        assert_eq!(
            to_value(encodings).unwrap(),
            json!(["utf-8", "utf-16le", "utf-16be"])
        );
        let error = ImportError {
            code: ImportErrorCode::TooManyRows,
            line: None,
        };
        assert_eq!(to_value(error).unwrap(), json!({ "code": "tooManyRows" }));
    }

    #[test]
    fn rows_omit_an_absent_raw_record() {
        let row = ImportRow {
            line: 2,
            cells: vec![
                ImportCell::Null,
                ImportCell::Bool(true),
                ImportCell::Text("x".into()),
                ImportCell::Number {
                    number: "1.10".into(),
                },
                ImportCell::Json { json: "[1]".into() },
                ImportCell::Missing { missing: true },
            ],
            raw: None,
            extra_cells: true,
            stray_quote: false,
        };
        assert_eq!(
            to_value(row).unwrap(),
            json!({
                "line": 2,
                "cells": [null, true, "x", { "number": "1.10" }, { "json": "[1]" }, { "missing": true }],
                "extraCells": true
            })
        );
    }
}
