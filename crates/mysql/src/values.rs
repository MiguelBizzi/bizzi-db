use db_core::integer_json;
use mysql_async::consts::ColumnType;
use mysql_async::{Column, Row, Value};
use serde_json::{json, Map, Value as Json};

/// One cell of a text or binary result, as JSON.
///
/// `DECIMAL` stays a string, and so does text that looks like a number. Binary and geometry become `\x` hex, the same
/// shape Postgres uses for `bytea`. `JSON` is parsed. `TINYINT` stays a number,
/// including `TINYINT(1)`, which MySQL uses as a boolean but still returns as
/// an integer.
pub fn cell_json(value: &Value, column: Option<&Column>) -> Json {
    let kind = column.map(|c| c.column_type());
    match value {
        Value::NULL => Json::Null,
        Value::Int(n) => integer_json(*n),
        Value::UInt(n) => integer_json(*n),
        Value::Float(n) => json!(n),
        Value::Double(n) => json!(n),
        Value::Bytes(bytes) => bytes_json(bytes, kind, column.map(is_binary).unwrap_or(false)),
        Value::Date(year, month, day, hour, minute, second, micros) => {
            if *hour == 0
                && *minute == 0
                && *second == 0
                && *micros == 0
                && kind == Some(ColumnType::MYSQL_TYPE_DATE)
            {
                json!(format!("{year:04}-{month:02}-{day:02}"))
            } else if *micros == 0 {
                json!(format!(
                    "{year:04}-{month:02}-{day:02} {hour:02}:{minute:02}:{second:02}"
                ))
            } else {
                json!(format!(
                    "{year:04}-{month:02}-{day:02} {hour:02}:{minute:02}:{second:02}.{micros:06}"
                ))
            }
        }
        Value::Time(negative, days, hours, minutes, seconds, micros) => {
            let sign = if *negative { "-" } else { "" };
            let hours = u32::from(*hours) + days * 24;
            json!(format!(
                "{sign}{hours:02}:{minutes:02}:{seconds:02}.{micros:06}"
            ))
        }
    }
}

/// Whether a column holds bytes, which are shown as hex. Text travels under the same types as
/// binary, so only charset 63, the binary one, tells them apart. Numbers and dates have it too.
pub fn is_binary(column: &Column) -> bool {
    holds_bytes(column.column_type(), column.character_set() == 63)
}

fn holds_bytes(kind: ColumnType, binary_charset: bool) -> bool {
    match kind {
        ColumnType::MYSQL_TYPE_GEOMETRY | ColumnType::MYSQL_TYPE_BIT => true,
        ColumnType::MYSQL_TYPE_STRING
        | ColumnType::MYSQL_TYPE_VAR_STRING
        | ColumnType::MYSQL_TYPE_VARCHAR
        | ColumnType::MYSQL_TYPE_BLOB
        | ColumnType::MYSQL_TYPE_TINY_BLOB
        | ColumnType::MYSQL_TYPE_MEDIUM_BLOB
        | ColumnType::MYSQL_TYPE_LONG_BLOB => binary_charset,
        _ => false,
    }
}

fn bytes_json(bytes: &[u8], kind: Option<ColumnType>, binary: bool) -> Json {
    if binary {
        return json!(hex_literal(bytes));
    }
    let text = lossy(bytes);
    let typed = match kind {
        Some(ColumnType::MYSQL_TYPE_JSON) => serde_json::from_slice(bytes).ok(),
        Some(
            ColumnType::MYSQL_TYPE_TINY
            | ColumnType::MYSQL_TYPE_SHORT
            | ColumnType::MYSQL_TYPE_LONG
            | ColumnType::MYSQL_TYPE_LONGLONG
            | ColumnType::MYSQL_TYPE_INT24
            | ColumnType::MYSQL_TYPE_YEAR,
        ) => text.parse::<i128>().ok().map(integer_json),
        Some(ColumnType::MYSQL_TYPE_FLOAT | ColumnType::MYSQL_TYPE_DOUBLE) => {
            text.parse::<f64>().ok().map(Json::from)
        }
        _ => None,
    };
    typed.unwrap_or_else(|| json!(text))
}

fn hex_literal(bytes: &[u8]) -> String {
    let mut out = String::from("\\x");
    for byte in bytes {
        out.push_str(&format!("{byte:02X}"));
    }
    out
}

fn lossy(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).into_owned()
}

pub fn column_names(row: &Row) -> Vec<String> {
    row.columns_ref()
        .iter()
        .map(|column| column.name_str().into_owned())
        .collect()
}

/// `keys` has one entry per column, in order.
pub fn row_object(row: &Row, keys: &[String]) -> Json {
    let mut map = Map::new();
    for (i, (column, key)) in row.columns_ref().iter().zip(keys).enumerate() {
        let value = row.get::<Value, _>(i).unwrap_or(Value::NULL);
        map.insert(key.clone(), cell_json(&value, Some(column)));
    }
    Json::Object(map)
}

pub fn cell_string(value: &Value) -> Option<String> {
    match cell_json(value, None) {
        Json::Null => None,
        Json::String(s) => Some(s),
        other => Some(other.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decimal_stays_a_string_and_tinyint_stays_a_number() {
        assert_eq!(
            bytes_json(b"10.50", Some(ColumnType::MYSQL_TYPE_NEWDECIMAL), false),
            json!("10.50")
        );
        assert_eq!(
            bytes_json(b"1", Some(ColumnType::MYSQL_TYPE_TINY), false),
            json!(1)
        );
    }

    #[test]
    fn text_is_never_read_as_a_number() {
        for text in ["42", "1.50", "1e3", "007", "hello"] {
            for kind in [
                ColumnType::MYSQL_TYPE_VAR_STRING,
                ColumnType::MYSQL_TYPE_STRING,
                ColumnType::MYSQL_TYPE_BLOB,
            ] {
                assert_eq!(bytes_json(text.as_bytes(), Some(kind), false), json!(text));
            }
        }
    }

    #[test]
    fn catalog_text_keeps_its_digits() {
        let value = Value::Bytes(b"1.50".to_vec());
        assert_eq!(cell_string(&value).as_deref(), Some("1.50"));
    }

    #[test]
    fn fixed_and_variable_binary_columns_are_hex() {
        for kind in [
            ColumnType::MYSQL_TYPE_STRING,
            ColumnType::MYSQL_TYPE_VAR_STRING,
        ] {
            assert_eq!(
                bytes_json(&[0xC3, 0x00], Some(kind), true),
                json!("\\xC300")
            );
        }
    }

    #[test]
    fn numbers_follow_the_column_type() {
        let cell = |text: &str, kind| bytes_json(text.as_bytes(), Some(kind), false);
        assert_eq!(cell("7", ColumnType::MYSQL_TYPE_LONG), json!(7));
        assert_eq!(
            cell("18446744073709551615", ColumnType::MYSQL_TYPE_LONGLONG),
            json!("18446744073709551615")
        );
        assert_eq!(cell("0.1", ColumnType::MYSQL_TYPE_DOUBLE), json!(0.1));
        assert_eq!(cell("1e30", ColumnType::MYSQL_TYPE_FLOAT), json!(1e30));
    }

    #[test]
    fn only_byte_types_with_the_binary_charset_are_hex() {
        assert!(holds_bytes(ColumnType::MYSQL_TYPE_STRING, true));
        assert!(!holds_bytes(ColumnType::MYSQL_TYPE_STRING, false));
        assert!(holds_bytes(ColumnType::MYSQL_TYPE_BIT, false));
        assert!(!holds_bytes(ColumnType::MYSQL_TYPE_LONG, true));
        assert!(!holds_bytes(ColumnType::MYSQL_TYPE_DATETIME, true));
        assert!(!holds_bytes(ColumnType::MYSQL_TYPE_JSON, true));
    }

    #[test]
    fn json_is_parsed_and_binary_is_hex() {
        assert_eq!(
            bytes_json(br#"{"a":1}"#, Some(ColumnType::MYSQL_TYPE_JSON), false),
            json!({"a": 1})
        );
        assert_eq!(
            bytes_json(&[0xDE, 0xAD], Some(ColumnType::MYSQL_TYPE_BLOB), true),
            json!("\\xDEAD")
        );
        assert_eq!(
            bytes_json(b"CREATE FUNCTION", Some(ColumnType::MYSQL_TYPE_BLOB), false),
            json!("CREATE FUNCTION")
        );
    }
}
