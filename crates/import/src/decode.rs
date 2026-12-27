use encoding_rs::{Encoding, UTF_16BE, UTF_16LE, UTF_8, WINDOWS_1252};

use crate::ImportEncoding;

pub(crate) struct Decoded {
    pub text: String,
    pub encoding: ImportEncoding,
    pub replaced_characters: bool,
}

pub(crate) fn decode(bytes: &[u8], forced: Option<ImportEncoding>) -> Decoded {
    let encoding = forced.unwrap_or_else(|| detect(bytes));
    let (text, replaced_characters) = codec(encoding).decode_with_bom_removal(bytes);
    Decoded {
        text: text.into_owned(),
        encoding,
        replaced_characters,
    }
}

fn detect(bytes: &[u8]) -> ImportEncoding {
    match Encoding::for_bom(bytes) {
        Some((found, _)) if found == UTF_16LE => ImportEncoding::Utf16Le,
        Some((found, _)) if found == UTF_16BE => ImportEncoding::Utf16Be,
        Some(_) => ImportEncoding::Utf8,
        None if std::str::from_utf8(bytes).is_ok() => ImportEncoding::Utf8,
        None => ImportEncoding::Windows1252,
    }
}

fn codec(encoding: ImportEncoding) -> &'static Encoding {
    match encoding {
        ImportEncoding::Utf8 => UTF_8,
        ImportEncoding::Utf16Le => UTF_16LE,
        ImportEncoding::Utf16Be => UTF_16BE,
        ImportEncoding::Windows1252 => WINDOWS_1252,
    }
}

#[cfg(test)]
mod tests {
    use crate::{ImportCell, ImportEncoding, ImportOptions, ParsedImport};

    fn options(encoding: Option<ImportEncoding>) -> ImportOptions {
        ImportOptions {
            format: None,
            encoding,
            delimiter: None,
            has_header: false,
        }
    }

    fn utf16(text: &str, unit: fn(u16) -> [u8; 2]) -> Vec<u8> {
        "\u{feff}"
            .encode_utf16()
            .chain(text.encode_utf16())
            .flat_map(unit)
            .collect()
    }

    #[test]
    fn detects_bom_then_utf8_then_windows_1252() {
        let cases = [
            ("\u{feff}São".as_bytes().to_vec(), ImportEncoding::Utf8),
            (utf16("São", u16::to_le_bytes), ImportEncoding::Utf16Le),
            (utf16("São", u16::to_be_bytes), ImportEncoding::Utf16Be),
            ("São".as_bytes().to_vec(), ImportEncoding::Utf8),
            (b"S\xE3o".to_vec(), ImportEncoding::Windows1252),
        ];
        for (bytes, encoding) in cases {
            let parsed = ParsedImport::parse("a.csv", &bytes, &options(None))
                .ok()
                .unwrap();
            assert_eq!(parsed.summary.encoding, encoding);
            assert!(!parsed.summary.replaced_characters);
            assert_eq!(parsed.rows(0, 1)[0].cells, [ImportCell::Text("São".into())]);
        }
    }

    #[test]
    fn forced_encoding_reports_replacements() {
        let forced = options(Some(ImportEncoding::Utf8));
        let parsed = ParsedImport::parse("a.csv", b"S\xE3o", &forced)
            .ok()
            .unwrap();
        assert_eq!(parsed.summary.encoding, ImportEncoding::Utf8);
        assert!(parsed.summary.replaced_characters);
    }
}
