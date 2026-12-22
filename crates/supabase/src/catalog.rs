use std::collections::HashMap;

use db_core::{DatabaseSchema, PolicyDefinition, ViewOption};
use serde::Deserialize;

#[derive(Debug, Deserialize)]
pub(crate) struct AccessFacts {
    tables: Vec<TableAccess>,
    policies: Vec<TablePolicy>,
    views: Vec<ViewOptions>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TableAccess {
    schema: String,
    table: String,
    row_security: bool,
}

#[derive(Debug, Deserialize)]
struct TablePolicy {
    schema: String,
    table: String,
    #[serde(flatten)]
    policy: PolicyDefinition,
}

#[derive(Debug, Deserialize)]
struct ViewOptions {
    schema: String,
    view: String,
    options: Vec<ViewOption>,
}

pub const MANAGED_SCHEMAS: &[&str] = &[
    "auth",
    "cron",
    "etl",
    "extensions",
    "net",
    "pgsodium",
    "pgsodium_masks",
    "pgbouncer",
    "pgtle",
    "pgmq",
    "realtime",
    "_realtime",
    "storage",
    "supabase_functions",
    "supabase_migrations",
    "vault",
    "graphql",
    "graphql_public",
];

/// Rows here mirror state the services keep elsewhere, such as the stored files or applied migrations.
const READ_ONLY_ROWS: &[(&str, &str)] = &[
    ("storage", "objects"),
    ("auth", "schema_migrations"),
    ("storage", "migrations"),
    ("realtime", "schema_migrations"),
];

pub(crate) const ACCESS_SQL: &str = "\
SELECT json_build_object(
  'tables', COALESCE((
    SELECT json_agg(json_build_object(
      'schema', n.nspname, 'table', c.relname, 'rowSecurity', c.relrowsecurity))
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r', 'p')
      AND n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
  ), '[]'),
  'policies', COALESCE((
    SELECT json_agg(json_build_object(
      'schema', schemaname, 'table', tablename, 'name', policyname, 'command', cmd,
      'permissive', permissive = 'PERMISSIVE', 'roles', roles,
      'usingExpr', qual, 'checkExpr', with_check)
      ORDER BY schemaname, tablename, policyname)
    FROM pg_policies
  ), '[]'),
  'views', COALESCE((
    SELECT json_agg(json_build_object(
      'schema', n.nspname, 'view', c.relname, 'options', COALESCE((
        SELECT json_agg(json_build_object(
          'name', o.option_name, 'value', COALESCE(o.option_value, '')) ORDER BY o.option_name)
        FROM pg_options_to_table(c.reloptions) o
      ), '[]')))
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('v', 'm')
      AND n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
  ), '[]')
)::text AS json";

pub(crate) const ACCESS_FINGERPRINT_SQL: &str = "\
SELECT to_json(md5(COALESCE(string_agg(part, E'\\n' ORDER BY part), '')))::text AS json
FROM (
  SELECT concat_ws(':', 'rls', n.nspname, c.relname, c.relrowsecurity) AS part
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE c.relkind IN ('r', 'p')
    AND n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
  UNION ALL
  SELECT concat_ws(':', 'policy', schemaname, tablename, policyname, cmd, permissive,
    roles::text, COALESCE(qual, ''), COALESCE(with_check, ''))
  FROM pg_policies
  UNION ALL
  SELECT concat_ws(':', 'view options', n.nspname, c.relname, c.reloptions::text)
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE c.relkind IN ('v', 'm')
    AND n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
  UNION ALL
  SELECT concat_ws(':', 'publication', pubname, schemaname, tablename)
  FROM pg_publication_tables
) access";

pub(crate) fn mark_managed(schema: &mut DatabaseSchema) {
    let managed = |name: &str| MANAGED_SCHEMAS.contains(&name).then_some(true);
    for table in &mut schema.tables {
        table.managed = managed(&table.schema);
        table.rows_read_only = READ_ONLY_ROWS
            .contains(&(table.schema.as_str(), table.name.as_str()))
            .then_some(true);
    }
    for routine in &mut schema.routines {
        routine.managed = managed(&routine.schema);
    }
}

/// Row security of a view, or of a table the facts do not list, stays unknown rather than reading as
/// "RLS off".
pub(crate) fn apply_access(schema: &mut DatabaseSchema, facts: AccessFacts) {
    let row_security: HashMap<_, _> = facts
        .tables
        .into_iter()
        .map(|table| ((table.schema, table.table), table.row_security))
        .collect();
    let mut policies: HashMap<_, Vec<PolicyDefinition>> = HashMap::new();
    for TablePolicy {
        schema,
        table,
        policy,
    } in facts.policies
    {
        policies.entry((schema, table)).or_default().push(policy);
    }
    let mut view_options: HashMap<_, _> = facts
        .views
        .into_iter()
        .map(|view| ((view.schema, view.view), view.options))
        .collect();
    for table in &mut schema.tables {
        let key = (table.schema.clone(), table.name.clone());
        table.row_security = row_security.get(&key).copied();
        table.policies = table
            .row_security
            .map(|_| policies.remove(&key).unwrap_or_default());
        table.view_options = view_options.remove(&key);
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use db_core::{
        DatabaseSchema, PolicyDefinition, RoutineDefinition, RoutineKind, Session, TableSchema,
        ViewOption,
    };
    use serde_json::json;

    use super::{apply_access, mark_managed, AccessFacts};
    use crate::session::fake::FakeSession;

    pub(crate) fn table(schema: &str, name: &str) -> TableSchema {
        serde_json::from_value(json!({
            "id": format!("{schema}.{name}"), "name": name, "schema": schema,
            "rowCount": 0, "sizeMb": 0.0, "tags": [], "columns": [], "indexes": [],
            "createdAt": "", "updatedAt": ""
        }))
        .unwrap()
    }

    fn routine(schema: &str) -> RoutineDefinition {
        RoutineDefinition {
            id: "1".into(),
            oid: "1".into(),
            schema: schema.into(),
            name: "f".into(),
            kind: RoutineKind::Function,
            identity_arguments: String::new(),
            parameters: Vec::new(),
            return_type: None,
            returns_set: false,
            language: "sql".into(),
            volatility: "stable".into(),
            is_strict: false,
            security_definer: false,
            parallel: None,
            leakproof: None,
            cost: None,
            rows: None,
            has_sql_body: false,
            comment: None,
            owner: None,
            data_access: None,
            execute_as: None,
            managed: None,
        }
    }

    async fn empty_schema() -> DatabaseSchema {
        FakeSession::default().introspect().await.unwrap()
    }

    #[tokio::test]
    async fn mark_managed_flags_platform_schemas_only() {
        let mut schema = empty_schema().await;
        schema.tables = vec![table("auth", "users"), table("public", "todos")];
        schema.routines = vec![routine("extensions"), routine("public")];
        mark_managed(&mut schema);
        assert_eq!(
            schema.tables.iter().map(|t| t.managed).collect::<Vec<_>>(),
            [Some(true), None]
        );
        assert_eq!(
            schema
                .routines
                .iter()
                .map(|r| r.managed)
                .collect::<Vec<_>>(),
            [Some(true), None]
        );
    }

    #[tokio::test]
    async fn rows_are_read_only_in_four_platform_tables() {
        let names = [
            "storage.objects",
            "auth.schema_migrations",
            "storage.migrations",
            "realtime.schema_migrations",
            "storage.buckets",
            "auth.users",
            "realtime.messages",
            "public.schema_migrations",
            "public.objects",
        ];
        let mut schema = empty_schema().await;
        schema.tables = names
            .iter()
            .map(|id| {
                let (schema, name) = id.split_once('.').unwrap();
                table(schema, name)
            })
            .collect();
        mark_managed(&mut schema);
        let read_only: Vec<_> = schema
            .tables
            .iter()
            .filter(|t| t.rows_read_only == Some(true))
            .map(|t| t.id.as_str())
            .collect();
        assert_eq!(read_only, names[..4]);
    }

    #[tokio::test]
    async fn apply_access_leaves_a_table_without_facts_unknown() {
        let facts: AccessFacts = serde_json::from_value(json!({
            "tables": [
                { "schema": "public", "table": "todos", "rowSecurity": true },
                { "schema": "public", "table": "open_notes", "rowSecurity": false }
            ],
            "policies": [{
                "schema": "public", "table": "todos", "name": "own rows", "command": "ALL",
                "permissive": true, "roles": ["authenticated"],
                "usingExpr": "(user_id = 1)", "checkExpr": null
            }],
            "views": [{
                "schema": "public", "view": "todo_titles",
                "options": [{ "name": "security_invoker", "value": "true" }]
            }]
        }))
        .unwrap();
        let mut schema = empty_schema().await;
        schema.tables = vec![
            table("public", "todos"),
            table("public", "open_notes"),
            table("public", "todo_titles"),
        ];
        apply_access(&mut schema, facts);
        let [todos, notes, view] = schema.tables.as_slice() else {
            panic!("three tables");
        };
        assert_eq!(todos.row_security, Some(true));
        assert_eq!(
            todos.policies,
            Some(vec![PolicyDefinition {
                name: "own rows".into(),
                command: "ALL".into(),
                permissive: true,
                roles: vec!["authenticated".into()],
                using_expr: Some("(user_id = 1)".into()),
                check_expr: None,
            }])
        );
        assert_eq!(notes.row_security, Some(false));
        assert_eq!(notes.policies, Some(Vec::new()));
        assert_eq!(view.row_security, None);
        assert_eq!(view.policies, None);
        assert_eq!(
            view.view_options,
            Some(vec![ViewOption {
                name: "security_invoker".into(),
                value: "true".into(),
            }])
        );
        assert_eq!(todos.view_options, None);
    }
}
