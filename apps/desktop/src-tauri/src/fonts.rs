use std::collections::BTreeMap;

use serde::Serialize;

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemFont {
    pub family: String,
    pub monospaced: bool,
}

fn collect(faces: impl Iterator<Item = (String, bool)>) -> Vec<SystemFont> {
    let mut families = BTreeMap::new();
    // A leading dot marks a face macOS keeps for itself.
    for (family, monospaced) in faces.filter(|(family, _)| !family.starts_with('.')) {
        *families
            .entry((family.to_lowercase(), family))
            .or_insert(false) |= monospaced;
    }
    families
        .into_iter()
        .map(|((_, family), monospaced)| SystemFont { family, monospaced })
        .collect()
}

#[tauri::command]
pub async fn system_fonts_list() -> Result<Vec<SystemFont>, String> {
    tokio::task::spawn_blocking(|| {
        let mut database = fontdb::Database::new();
        database.load_system_fonts();
        collect(database.faces().filter_map(|face| {
            let (family, _) = face.families.first()?;
            Some((family.clone(), face.monospaced))
        }))
    })
    .await
    .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fonts(faces: &[(&str, bool)]) -> Vec<(String, bool)> {
        collect(
            faces
                .iter()
                .map(|(family, mono)| (family.to_string(), *mono)),
        )
        .into_iter()
        .map(|font| (font.family, font.monospaced))
        .collect()
    }

    fn expected(fonts: &[(&str, bool)]) -> Vec<(String, bool)> {
        fonts.iter().map(|(f, m)| (f.to_string(), *m)).collect()
    }

    #[test]
    fn fonts_are_sorted_without_case() {
        assert_eq!(
            fonts(&[
                ("menlo", true),
                ("Arial", false),
                ("Zapfino", false),
                ("courier", true)
            ]),
            expected(&[
                ("Arial", false),
                ("courier", true),
                ("menlo", true),
                ("Zapfino", false)
            ]),
        );
    }

    #[test]
    fn fonts_are_unique_and_monospaced_when_any_face_is() {
        assert_eq!(
            fonts(&[
                ("Menlo", false),
                ("Arial", false),
                ("Menlo", true),
                ("Menlo", false)
            ]),
            expected(&[("Arial", false), ("Menlo", true)]),
        );
    }

    #[test]
    fn fonts_hidden_by_the_system_are_left_out() {
        assert_eq!(
            fonts(&[(".SF NS Mono", true), ("Menlo", true)]),
            expected(&[("Menlo", true)]),
        );
    }
}
