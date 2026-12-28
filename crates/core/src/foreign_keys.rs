use std::collections::HashMap;
use std::hash::Hash;

use crate::ForeignKeyRef;

/// The key each column reports, from one row per column of every constraint of each table.
///
/// A column in several keys reports a single-column one over a composite one, then the first by
/// constraint name. `composite` is set here because the winner can hide the other columns' key.
pub fn column_foreign_keys<T: Clone + Eq + Hash>(
    rows: Vec<(T, String, ForeignKeyRef)>,
) -> HashMap<(T, String), ForeignKeyRef> {
    let mut columns: HashMap<(T, Option<String>), usize> = HashMap::new();
    for (table, _, key) in &rows {
        *columns
            .entry((table.clone(), key.name.clone()))
            .or_default() += 1;
    }
    let mut chosen: HashMap<(T, String), ForeignKeyRef> = HashMap::new();
    for (table, column, mut key) in rows {
        key.composite = (columns[&(table.clone(), key.name.clone())] > 1).then_some(true);
        let slot = (table, column);
        let wins = chosen
            .get(&slot)
            .is_none_or(|held| (key.composite, &key.name) < (held.composite, &held.name));
        if wins {
            chosen.insert(slot, key);
        }
    }
    chosen
}

#[cfg(test)]
mod tests {
    use super::*;

    fn row(table: u8, column: &str, name: &str) -> (u8, String, ForeignKeyRef) {
        let key = ForeignKeyRef {
            target_table: "target".into(),
            target_column: column.into(),
            target_schema: None,
            on_delete: None,
            on_update: None,
            name: Some(name.into()),
            composite: None,
        };
        (table, column.into(), key)
    }

    fn chosen(rows: Vec<(u8, String, ForeignKeyRef)>, column: &str) -> (String, Option<bool>) {
        let keys = column_foreign_keys(rows);
        let key = &keys[&(1, column.to_string())];
        (key.name.clone().unwrap(), key.composite)
    }

    #[test]
    fn the_first_name_wins_within_each_kind_in_any_row_order() {
        let mut singles = vec![row(1, "a", "y"), row(1, "a", "x")];
        let mut composites = vec![
            row(1, "a", "n"),
            row(1, "b", "n"),
            row(1, "a", "m"),
            row(1, "c", "m"),
        ];
        for _ in 0..2 {
            assert_eq!(chosen(singles.clone(), "a"), ("x".into(), None));
            assert_eq!(chosen(composites.clone(), "a"), ("m".into(), Some(true)));
            singles.reverse();
            composites.reverse();
        }
    }

    #[test]
    fn a_name_repeated_on_another_table_is_not_composite() {
        let rows = vec![row(1, "a", "fk"), row(2, "a", "fk")];
        assert_eq!(chosen(rows, "a"), ("fk".into(), None));
    }
}
