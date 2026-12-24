use std::collections::HashSet;

/// The key each column's value has in a row object, or `None` when the names
/// are already distinct and are the keys.
///
/// The first column of a name keeps it and later ones are numbered: `id`,
/// `id (2)`. Columns without a name are keyed by position: `#1`, `#2`. The
/// result depends only on `names`, so every page of a query has the same keys.
pub fn column_keys(names: &[String]) -> Option<Vec<String>> {
    let mut used: HashSet<String> = names.iter().cloned().collect();
    if used.len() == names.len() {
        return None;
    }
    let mut seen = HashSet::new();
    let keys = names
        .iter()
        .enumerate()
        .map(|(index, name)| {
            if !name.is_empty() && seen.insert(name) {
                return name.clone();
            }
            let (base, mut key, mut number) = if name.is_empty() {
                let position = format!("#{}", index + 1);
                (position.clone(), position, 2)
            } else {
                (name.clone(), format!("{name} (2)"), 3)
            };
            while !used.insert(key.clone()) {
                key = format!("{base} ({number})");
                number += 1;
            }
            key
        })
        .collect();
    Some(keys)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn keys(names: &[&str]) -> Option<Vec<String>> {
        let names: Vec<String> = names.iter().map(|name| name.to_string()).collect();
        column_keys(&names)
    }

    fn some(keys: &[&str]) -> Option<Vec<String>> {
        Some(keys.iter().map(|key| key.to_string()).collect())
    }

    #[test]
    fn distinct_names_need_no_keys() {
        assert_eq!(keys(&[]), None);
        assert_eq!(keys(&["id", "ID", "name"]), None);
        assert_eq!(keys(&["id", ""]), None);
    }

    #[test]
    fn repeated_names_are_numbered() {
        assert_eq!(
            keys(&["id", "name", "id", "id"]),
            some(&["id", "name", "id (2)", "id (3)"])
        );
    }

    #[test]
    fn unnamed_columns_are_keyed_by_position() {
        assert_eq!(keys(&["", "a", ""]), some(&["#1", "a", "#3"]));
    }

    #[test]
    fn a_made_up_key_never_takes_a_real_name() {
        assert_eq!(
            keys(&["id", "id", "id (2)"]),
            some(&["id", "id (3)", "id (2)"])
        );
        assert_eq!(keys(&["", "", "#1"]), some(&["#1 (2)", "#2", "#1"]));
    }
}
