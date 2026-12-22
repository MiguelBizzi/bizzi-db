/// PostgreSQL has no row security for a materialized view or a foreign table, so one is reported when
/// a role the project's API uses can read it. A trigger function cannot be called, so its rights
/// expose nothing.
pub(super) const SQL: &str = "\
WITH found AS (
  SELECT CASE c.relkind WHEN 'v' THEN 'bypassView' WHEN 'm' THEN 'materializedView'
      WHEN 'f' THEN 'foreignTable' ELSE CASE WHEN c.relrowsecurity THEN 'noPolicyTable'
        ELSE 'openTable' END END AS kind,
    n.nspname AS schema, c.relname AS name, json_build_object() AS details
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND NOT EXISTS (
    SELECT 1 FROM pg_depend d
    WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e'
  ) AND (
    (c.relkind IN ('r', 'p') AND (NOT c.relrowsecurity
      OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid)))
    OR (c.relkind = 'v' AND NOT EXISTS (
      SELECT 1 FROM pg_options_to_table(c.reloptions)
      WHERE option_name = 'security_invoker' AND option_value::boolean))
    OR (c.relkind IN ('m', 'f') AND EXISTS (
      SELECT 1 FROM pg_roles r
      WHERE r.rolname IN ('anon', 'authenticated')
        AND has_any_column_privilege(r.oid, c.oid, 'SELECT')))
  )
  UNION ALL
  SELECT 'definerFunction', n.nspname, p.proname, json_build_object(
    'arguments', pg_get_function_identity_arguments(p.oid),
    'inputTypes', array_to_string(ARRAY(
      SELECT quote_ident(tn.nspname) || '.' || quote_ident(t.typname)
      FROM unnest(p.proargtypes) WITH ORDINALITY input (type, place)
      JOIN pg_type t ON t.oid = input.type
      JOIN pg_namespace tn ON tn.oid = t.typnamespace
      ORDER BY place), ', '),
    'argumentTypes', array_to_string(ARRAY(
      SELECT CASE input.mode WHEN 'o' THEN 'OUT ' WHEN 'b' THEN 'INOUT '
          WHEN 'v' THEN 'VARIADIC ' ELSE 'IN ' END
        || quote_ident(tn.nspname) || '.' || quote_ident(t.typname)
      FROM unnest(COALESCE(p.proallargtypes, p.proargtypes::oid[]), p.proargmodes)
        WITH ORDINALITY input (type, mode, place)
      JOIN pg_type t ON t.oid = input.type
      JOIN pg_namespace tn ON tn.oid = t.typnamespace
      WHERE input.mode IS DISTINCT FROM 't'
      ORDER BY place), ', '),
    'procedure', (p.prokind = 'p')::text,
    'roles', callers.roles,
    'fixedSearchPath', EXISTS (
      SELECT 1 FROM unnest(p.proconfig) setting WHERE setting LIKE 'search\\_path=%')::text)
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  CROSS JOIN LATERAL (
    SELECT string_agg(r.rolname, ', ' ORDER BY r.rolname) AS roles FROM pg_roles r
    WHERE r.rolname IN ('anon', 'authenticated')
      AND has_function_privilege(r.oid, p.oid, 'EXECUTE')
  ) callers
  WHERE n.nspname = 'public' AND p.prosecdef AND callers.roles IS NOT NULL
    AND p.prorettype NOT IN ('trigger'::regtype, 'event_trigger'::regtype)
    AND NOT EXISTS (
      SELECT 1 FROM pg_depend d
      WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')
)
SELECT json_build_object(
  'metrics', json_build_array(
    json_build_object('key', 'openTables', 'value',
      count(*) FILTER (WHERE kind = 'openTable')),
    json_build_object('key', 'bypassViews', 'value',
      count(*) FILTER (WHERE kind = 'bypassView')),
    json_build_object('key', 'unprotected', 'value',
      count(*) FILTER (WHERE kind IN ('materializedView', 'foreignTable'))),
    json_build_object('key', 'noPolicyTables', 'value',
      count(*) FILTER (WHERE kind = 'noPolicyTable')),
    json_build_object('key', 'definerFunctions', 'value',
      count(*) FILTER (WHERE kind = 'definerFunction'))
  ),
  'items', COALESCE(json_agg(json_build_object(
    'kind', kind, 'schema', schema, 'name', name, 'details', details
  ) ORDER BY schema, name, details->>'arguments'), '[]')
)::text AS json
FROM found";

#[cfg(test)]
mod tests {
    use super::SQL;
    use crate::overview::testing::{after, after_as, items, metric, names};

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_view_that_runs_as_the_caller_is_not_a_bypass() {
        let data = after(
            "CREATE VIEW public.bizzi_true WITH (security_invoker = true) AS SELECT 1 AS one; \
             CREATE VIEW public.bizzi_on WITH (security_invoker = ON) AS SELECT 1 AS one; \
             CREATE VIEW public.bizzi_1 WITH (security_invoker = 1) AS SELECT 1 AS one; \
             CREATE VIEW public.bizzi_yes WITH (security_invoker = yes) AS SELECT 1 AS one; \
             CREATE VIEW public.bizzi_t WITH (security_invoker = 'T') AS SELECT 1 AS one; \
             CREATE VIEW public.bizzi_off WITH (security_invoker = false) AS SELECT 1 AS one",
            SQL,
        )
        .await;
        let views: Vec<_> = data["items"]
            .as_array()
            .expect("items")
            .iter()
            .filter(|item| item["kind"] == "bypassView")
            .map(|item| item["name"].as_str().unwrap())
            .collect();
        assert_eq!(views, ["bizzi_off", "todo_titles"]);
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn relations_that_cannot_have_row_security_are_reported_when_the_api_reads_them() {
        const FOREIGN: &str = "CREATE FOREIGN DATA WRAPPER bizzi_w; \
            CREATE SERVER bizzi_s FOREIGN DATA WRAPPER bizzi_w; \
            CREATE FOREIGN TABLE public.bizzi_foreign (one int) SERVER bizzi_s; \
            GRANT SELECT ON public.bizzi_foreign TO authenticated; \
            CREATE FOREIGN TABLE public.bizzi_foreign_private (one int) SERVER bizzi_s";
        let data = after_as(
            "supabase_admin",
            &format!(
                "{FOREIGN}; \
                 CREATE MATERIALIZED VIEW public.bizzi_mv AS SELECT 1 AS one; \
                 GRANT SELECT (one) ON public.bizzi_mv TO anon; \
                 CREATE MATERIALIZED VIEW public.bizzi_mv_private AS SELECT 1 AS one"
            ),
            SQL,
        )
        .await;
        let found: Vec<_> = data["items"]
            .as_array()
            .expect("items")
            .iter()
            .map(|item| {
                (
                    item["kind"].as_str().unwrap(),
                    item["name"].as_str().unwrap(),
                )
            })
            .filter(|(_, name)| name.starts_with("bizzi_"))
            .collect();
        assert_eq!(
            found,
            [
                ("foreignTable", "bizzi_foreign"),
                ("materializedView", "bizzi_mv")
            ]
        );
        assert_eq!(metric(&data, "unprotected"), 2);
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_table_or_view_owned_by_an_extension_is_not_reported() {
        let data = after(
            "CREATE EXTENSION ltree; \
             CREATE TABLE public.bizzi_member (one int); \
             CREATE VIEW public.bizzi_member_view AS SELECT 1 AS one; \
             ALTER EXTENSION ltree ADD TABLE public.bizzi_member; \
             ALTER EXTENSION ltree ADD VIEW public.bizzi_member_view",
            SQL,
        )
        .await;
        let names: Vec<_> = data["items"]
            .as_array()
            .expect("items")
            .iter()
            .filter_map(|item| item["name"].as_str())
            .filter(|name| name.starts_with("bizzi_"))
            .collect();
        assert!(names.is_empty(), "{names:?}");
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_table_with_row_security_and_no_policy_is_reported() {
        let data = after(
            "CREATE TABLE public.bizzi_closed (one int); \
             ALTER TABLE public.bizzi_closed ENABLE ROW LEVEL SECURITY; \
             CREATE TABLE public.bizzi_ruled (one int); \
             ALTER TABLE public.bizzi_ruled ENABLE ROW LEVEL SECURITY; \
             CREATE POLICY anyone ON public.bizzi_ruled USING (true)",
            SQL,
        )
        .await;
        assert_eq!(names(&data, "noPolicyTable"), ["bizzi_closed", "users"]);
        assert_eq!(metric(&data, "noPolicyTables"), 2);
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn functions_that_run_with_their_owners_rights_are_reported_when_the_api_can_call_them() {
        let data = after(
            "CREATE FUNCTION public.bizzi_private() RETURNS int LANGUAGE sql SECURITY DEFINER \
               AS 'SELECT 1'; \
             REVOKE EXECUTE ON FUNCTION public.bizzi_private() FROM PUBLIC; \
             CREATE PROCEDURE public.bizzi_signed_in(a int, INOUT b text, OUT c \"char\") \
               LANGUAGE sql SECURITY DEFINER SET search_path = '' AS 'SELECT b, NULL::\"char\"'; \
             REVOKE EXECUTE ON PROCEDURE public.bizzi_signed_in(int, text) FROM PUBLIC; \
             GRANT EXECUTE ON PROCEDURE public.bizzi_signed_in(int, text) TO authenticated",
            SQL,
        )
        .await;
        let found: Vec<_> = items(&data, "definerFunction")
            .iter()
            .map(|item| {
                let details = &item["details"];
                [
                    &item["name"],
                    &details["arguments"],
                    &details["inputTypes"],
                    &details["argumentTypes"],
                    &details["roles"],
                    &details["fixedSearchPath"],
                    &details["procedure"],
                ]
                .map(|value| value.as_str().expect("text"))
            })
            .collect();
        assert_eq!(
            found,
            [
                [
                    "bizzi_signed_in",
                    "IN a integer, INOUT b text, OUT c \"char\"",
                    "pg_catalog.int4, pg_catalog.text",
                    "IN pg_catalog.int4, INOUT pg_catalog.text, OUT pg_catalog.\"char\"",
                    "authenticated",
                    "true",
                    "true"
                ],
                [
                    "count_done_todos",
                    "owner_id bigint",
                    "pg_catalog.int8",
                    "IN pg_catalog.int8",
                    "anon, authenticated",
                    "true",
                    "false"
                ],
                [
                    "count_users",
                    "",
                    "",
                    "",
                    "anon, authenticated",
                    "false",
                    "false"
                ],
            ]
        );
        assert_eq!(metric(&data, "definerFunctions"), 3);
    }
}
