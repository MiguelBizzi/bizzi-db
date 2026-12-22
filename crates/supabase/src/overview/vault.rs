use super::shape::Shape;
use super::sql::restricted;
use super::UNREADABLE_SQL;

const LISTED: usize = 200;

/// `None` without the Vault. Only the names are read, never a value, encrypted or not.
pub(super) fn sql(shape: &Shape) -> Option<String> {
    if !shape.exists("vault", "secrets") {
        return None;
    }
    if !shape.has("vault", "secrets", &["name"]) {
        return Some(UNREADABLE_SQL.into());
    }
    let restricted = restricted(&["vault.secrets"]);
    Some(format!(
        "\
SELECT json_build_object(
  'metrics', json_build_array(
    json_build_object('key', 'secrets', 'value', (SELECT count(*) FROM vault.secrets)),
    json_build_object('key', 'restricted', 'value', {restricted})
  ),
  'items', COALESCE((
    SELECT json_agg(json_build_object('kind', 'vaultSecret', 'name', COALESCE(name, ''),
      'details', json_build_object()) ORDER BY name)
    FROM (SELECT name FROM vault.secrets ORDER BY name LIMIT {LISTED}) names
  ), '[]')
)::text AS json"
    ))
}

#[cfg(test)]
mod tests {
    use super::sql;
    use crate::overview::shape::Shape;
    use crate::overview::testing::{after, metric, names, seed_shape};

    #[test]
    fn a_project_without_the_vault_has_no_section() {
        assert_eq!(sql(&Shape::default()), None);
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn only_the_names_of_the_secrets_are_listed() {
        let data = after("SELECT 1", &sql(&seed_shape().await).expect("a statement")).await;
        assert_eq!(metric(&data, "secrets"), 2);
        assert_eq!(names(&data, "vaultSecret"), ["mock_api_key", ""]);
        for item in data["items"].as_array().unwrap() {
            assert!(item["details"].as_object().unwrap().is_empty());
        }
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_vault_the_role_cannot_read_says_so() {
        let closed = sql(&seed_shape().await.closed("vault", "secrets")).expect("a statement");
        assert_eq!(metric(&after("SELECT 1", &closed).await, "unreadable"), 1);
    }
}
