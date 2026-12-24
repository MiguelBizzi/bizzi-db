mod csv;
mod decode;

use serde::{Deserialize, Serialize};

pub const MAX_IMPORT_BYTES: usize = 50 * 1024 * 1024;
pub const MAX_IMPORT_ROWS: usize = 100_000;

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
}

pub struct ParsedImport {
    pub summary: ImportSummary,
    text: String,
    records: Records,
}

enum Records {
    Csv(csv::CsvRecords),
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
        let format = options.format.unwrap_or(ImportFormat::Csv);
        let (columns, records) = match format {
            ImportFormat::Csv => {
                let (columns, records) = csv::parse(file_name, &decoded.text, options)?;
                (columns, Records::Csv(records))
            }
            ImportFormat::Json => return Err(ImportErrorCode::Syntax.into()),
        };
        let (row_count, delimiter) = match &records {
            Records::Csv(records) => (records.len(), Some(records.delimiter())),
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
                ImportCell::Json { json: "[1]".into() },
                ImportCell::Missing { missing: true },
            ],
            raw: None,
            extra_cells: true,
        };
        assert_eq!(
            to_value(row).unwrap(),
            json!({
                "line": 2,
                "cells": [null, true, "x", { "json": "[1]" }, { "missing": true }],
                "extraCells": true
            })
        );
    }
}
