use db_core::{column_keys, integer_json};
use serde_json::{json, Map, Value};
use tokio_postgres::types::Type;
use tokio_postgres::{SimpleQueryMessage, SimpleQueryRow};

pub struct SimpleResult {
    pub columns: Vec<String>,
    pub column_keys: Option<Vec<String>>,
    pub binary_columns: Option<Vec<String>>,
    pub rows: Vec<Value>,
    pub affected_rows: u64,
}

/// `types[i]` is the type of result column `i`. The simple protocol sends only text, which cannot
/// say whether `1.50` is a number, so a column of unknown type stays text.
pub fn collect_simple(messages: Vec<SimpleQueryMessage>, types: &[Type]) -> SimpleResult {
    let mut columns = Vec::new();
    let mut keys = None;
    let mut rows = Vec::new();
    let mut affected_rows = 0u64;

    for message in messages {
        match message {
            SimpleQueryMessage::Row(row) => {
                if columns.is_empty() {
                    columns = column_names(&row);
                    keys = column_keys(&columns);
                }
                rows.push(simple_row_to_object(
                    &row,
                    keys.as_ref().unwrap_or(&columns),
                    types,
                ));
            }
            SimpleQueryMessage::CommandComplete(count) => {
                affected_rows = affected_rows.saturating_add(count);
            }
            _ => {}
        }
    }

    let affected_rows = finalize_affected(affected_rows, rows.len());
    SimpleResult {
        binary_columns: binary_columns(keys.as_ref().unwrap_or(&columns), types),
        columns,
        column_keys: keys,
        rows,
        affected_rows,
    }
}

fn binary_columns(keys: &[String], types: &[Type]) -> Option<Vec<String>> {
    let binary: Vec<String> = keys
        .iter()
        .zip(types)
        .filter(|(_, kind)| **kind == Type::BYTEA)
        .map(|(key, _)| key.clone())
        .collect();
    (!binary.is_empty()).then_some(binary)
}

/// The single number a `SELECT COUNT(*)` returned.
pub fn first_count(messages: &[SimpleQueryMessage]) -> Option<u64> {
    messages.iter().find_map(|message| match message {
        SimpleQueryMessage::Row(row) => row.get(0)?.parse().ok(),
        _ => None,
    })
}

fn finalize_affected(affected: u64, row_count: usize) -> u64 {
    if affected == 0 {
        row_count as u64
    } else {
        affected
    }
}

fn column_names(row: &SimpleQueryRow) -> Vec<String> {
    (0..row.columns().len())
        .filter_map(|i| row.columns().get(i).map(|c| c.name().to_string()))
        .collect()
}

fn simple_row_to_object(row: &SimpleQueryRow, keys: &[String], types: &[Type]) -> Value {
    let mut map = Map::new();
    for (i, key) in keys.iter().enumerate() {
        map.insert(key.clone(), simple_cell(row.get(i), types.get(i)));
    }
    Value::Object(map)
}

fn simple_cell(raw: Option<&str>, kind: Option<&Type>) -> Value {
    let Some(text) = raw else {
        return Value::Null;
    };
    let typed = match kind {
        Some(&Type::BOOL) => match text {
            "t" => Some(json!(true)),
            "f" => Some(json!(false)),
            _ => None,
        },
        Some(&Type::INT2 | &Type::INT4 | &Type::INT8 | &Type::OID) => {
            text.parse::<i64>().ok().map(integer_json)
        }
        // JSON has no NaN or Infinity, so those keep PostgreSQL's words.
        Some(&Type::FLOAT4 | &Type::FLOAT8) => text
            .parse::<f64>()
            .ok()
            .filter(|number| number.is_finite())
            .map(Value::from),
        _ => None,
    };
    typed.unwrap_or_else(|| json!(text))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn text_is_never_read_as_another_type() {
        for text in ["true", "FALSE", "42", "1.50", "1e3", "007", "hello"] {
            for kind in [None, Some(&Type::TEXT), Some(&Type::JSONB)] {
                assert_eq!(simple_cell(Some(text), kind), json!(text));
            }
        }
        assert_eq!(simple_cell(None, Some(&Type::TEXT)), json!(null));
    }

    #[test]
    fn bool_columns_map_t_and_f() {
        assert_eq!(simple_cell(Some("t"), Some(&Type::BOOL)), json!(true));
        assert_eq!(simple_cell(Some("f"), Some(&Type::BOOL)), json!(false));
        assert_eq!(simple_cell(Some("t"), Some(&Type::TEXT)), json!("t"));
        assert_eq!(simple_cell(Some("f"), None), json!("f"));
    }

    #[test]
    fn numbers_follow_the_column_type() {
        let cell = |text, kind| simple_cell(Some(text), Some(&kind));
        assert_eq!(cell("42", Type::INT4), json!(42));
        assert_eq!(
            cell("9007199254740993", Type::INT8),
            json!("9007199254740993")
        );
        assert_eq!(cell("0.1", Type::FLOAT8), json!(0.1));
        assert_eq!(cell("1", Type::FLOAT8), json!(1.0));
        assert_eq!(cell("NaN", Type::FLOAT8), json!("NaN"));
        assert_eq!(cell("Infinity", Type::FLOAT4), json!("Infinity"));
        assert_eq!(cell("42", Type::NUMERIC), json!("42"));
        assert_eq!(cell("1.50", Type::NUMERIC), json!("1.50"));
        assert_eq!(cell("101", Type::BIT), json!("101"));
    }

    #[test]
    fn binary_columns_are_named_by_key() {
        let keys = ["data".to_string(), "data (2)".to_string()];
        assert_eq!(
            binary_columns(&keys, &[Type::TEXT, Type::BYTEA]),
            Some(vec!["data (2)".to_string()])
        );
        assert_eq!(binary_columns(&keys, &[Type::TEXT, Type::TEXT]), None);
        assert_eq!(binary_columns(&keys, &[]), None);
    }

    #[test]
    fn finalizes_affected_rows() {
        assert_eq!(finalize_affected(0, 4), 4);
        assert_eq!(finalize_affected(9, 4), 9);
    }
}
