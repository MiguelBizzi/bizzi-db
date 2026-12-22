/// Settings are read by name: others, such as `pgrst.jwt_secret`, can hold a secret.
/// The API signs in as `authenticator` and takes over the caller's role, whose own limit wins. For
/// its own role a setting for this database wins over the general one. For the others PostgREST reads
/// the general one only (`pg_roles.rolconfig`, in its `Config/Database.hs`).
pub(super) const SQL: &str = "\
SELECT json_build_object(
  'metrics', '[]'::json,
  'items', COALESCE((SELECT json_agg(item ORDER BY part, name) FROM (
    SELECT json_build_object('kind', 'apiRole', 'name', rolname,
      'details', json_build_object('statementTimeout', (
        SELECT substr(setting, length('statement_timeout=') + 1)
        FROM pg_db_role_setting s CROSS JOIN unnest(s.setconfig) setting
        WHERE s.setrole = r.oid AND setting LIKE 'statement\\_timeout=%' AND s.setdatabase IN (
          0, (SELECT oid FROM pg_database
            WHERE datname = current_database() AND r.rolname = 'authenticator'))
        ORDER BY s.setdatabase DESC LIMIT 1))) AS item, 1 AS part, rolname AS name
    FROM pg_roles r
    WHERE rolname IN ('anon', 'authenticated', 'service_role', 'authenticator')
    UNION ALL
    (SELECT json_build_object('kind', 'apiSchemas',
      'name', substr(setting, length('pgrst.db_schemas=') + 1),
      'details', json_build_object()), 2, NULL
    FROM pg_db_role_setting s
    JOIN pg_roles r ON r.oid = s.setrole AND r.rolname = 'authenticator'
    CROSS JOIN unnest(s.setconfig) setting
    WHERE setting LIKE 'pgrst.db\\_schemas=%' AND s.setdatabase IN (
      0, (SELECT oid FROM pg_database WHERE datname = current_database()))
    ORDER BY s.setdatabase DESC LIMIT 1)
  ) items), '[]')
)::text AS json";

#[cfg(test)]
mod tests {
    use super::SQL;
    use crate::overview::testing::{after_as, items, names};

    async fn read(setup: &str) -> serde_json::Value {
        after_as("supabase_admin", setup, SQL).await
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn each_role_has_its_own_limit() {
        let data = read("ALTER ROLE authenticated RESET statement_timeout").await;
        let limits: Vec<_> = items(&data, "apiRole")
            .iter()
            .map(|item| {
                (
                    item["name"].as_str().unwrap(),
                    item["details"]["statementTimeout"].as_str(),
                )
            })
            .collect();
        assert_eq!(
            limits,
            [
                ("anon", Some("3s")),
                ("authenticated", None),
                ("authenticator", Some("8s")),
                ("service_role", None),
            ]
        );
        assert_eq!(names(&data, "apiSchemas"), ["public, graphql_public"]);
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_setting_for_this_database_wins_and_no_other_setting_is_read() {
        let data = read(
            "ALTER ROLE authenticator SET pgrst.jwt_secret = 'never-read'; \
             ALTER ROLE authenticator IN DATABASE postgres SET pgrst.db_schemas = 'api'",
        )
        .await;
        assert_eq!(names(&data, "apiSchemas"), ["api"]);
        assert!(!data.to_string().contains("never-read"));
        let data = read("ALTER ROLE authenticator RESET ALL").await;
        assert!(names(&data, "apiSchemas").is_empty());
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_limit_for_this_database_counts_only_for_the_role_the_api_signs_in_as() {
        let data = read(
            "ALTER ROLE anon IN DATABASE postgres SET statement_timeout = '1s'; \
             ALTER ROLE service_role IN DATABASE postgres SET statement_timeout = '60s'; \
             ALTER ROLE authenticator IN DATABASE postgres SET statement_timeout = '20s'",
        )
        .await;
        let limit = |role: &str| {
            let roles = items(&data, "apiRole");
            let role = roles.iter().find(|item| item["name"] == role).unwrap();
            role["details"]["statementTimeout"].clone()
        };
        assert_eq!(limit("anon"), "3s");
        assert!(limit("service_role").is_null());
        assert_eq!(limit("authenticator"), "20s");
    }
}
