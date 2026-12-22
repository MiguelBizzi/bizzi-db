use db_postgres::quote_ident;

use super::shape::Shape;
use super::sql::{epoch, foreign_schemas, iso, safe_text};

/// The most findings listed of each kind; the metrics count all of them.
const LISTED: usize = 100;
/// Enough for the statement to be opened in the editor.
const STATEMENT_CHARS: usize = 10_000;

/// Every table's files are measured, as only their size on disk is exact.
const LARGEST: &str = "\
  SELECT json_build_object('kind', 'largestTable', 'schema', schema, 'name', name,
    'details', json_build_object('bytes', bytes::text, 'indexBytes', pg_indexes_size(oid)::text,
      'rowsEstimate', CASE WHEN rows >= 0 THEN rows::bigint::text END)) AS item,
    1 AS part, row_number() OVER (ORDER BY bytes DESC) AS place
  FROM (
    SELECT c.oid, n.nspname AS schema, c.relname AS name, c.reltuples AS rows,
      pg_total_relation_size(c.oid) AS bytes
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r', 'm') AND c.relpersistence <> 't'
      AND n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
    ORDER BY bytes DESC NULLS LAST LIMIT 5
  ) largest
  WHERE bytes IS NOT NULL";

/// An index serves a key when the key's columns are its first ones, in any order. One that leaves
/// out only the rows without a value still does. A partition's keys come from its parent.
fn unindexed(schemas: &str) -> String {
    format!(
        "\
  SELECT n.nspname AS schema, c.relname AS name, c.reltuples AS rows, k.conname, f.relname AS target,
    fn.nspname AS target_schema, (
      SELECT json_agg(a.attname ORDER BY key.place)
      FROM unnest(k.conkey) WITH ORDINALITY AS key (attnum, place)
      JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = key.attnum
    ) AS columns
  FROM pg_constraint k
  JOIN pg_class c ON c.oid = k.conrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  JOIN pg_class f ON f.oid = k.confrelid
  JOIN pg_namespace fn ON fn.oid = f.relnamespace
  WHERE k.contype = 'f' AND k.conparentid = 0 AND n.nspname NOT IN ({schemas})
    AND NOT EXISTS (
      SELECT 1 FROM pg_index i
      WHERE i.indrelid = k.conrelid AND i.indisvalid
        AND (i.indpred IS NULL
          OR pg_get_expr(i.indpred, i.indrelid) ~ '^\\((\"[^\"]+\"|\\w+) IS NOT NULL\\)$')
        AND (i.indkey::int2[])[0:cardinality(k.conkey) - 1] @> k.conkey)"
    )
}

/// Leaves out the ones that enforce something, and a partition's, which cannot be dropped alone.
fn unused(schemas: &str) -> String {
    format!(
        "\
  SELECT s.schemaname AS schema, s.relname AS table_name, s.indexrelname AS name,
    pg_relation_size(s.indexrelid) AS bytes, EXISTS (
      SELECT 1 FROM pg_constraint k
      WHERE k.contype = 'f' AND k.conrelid = i.indrelid
        AND (i.indkey::int2[])[0:cardinality(k.conkey) - 1] @> k.conkey
    ) AS foreign_key
  FROM pg_stat_user_indexes s
  JOIN pg_index i ON i.indexrelid = s.indexrelid
  JOIN pg_class c ON c.oid = s.indexrelid
  WHERE s.idx_scan = 0 AND NOT i.indisunique AND NOT i.indisprimary AND NOT i.indisexclusion
    AND NOT i.indisreplident AND NOT c.relispartition AND s.schemaname NOT IN ({schemas})
    AND NOT EXISTS (
      SELECT 1 FROM pg_depend d
      WHERE d.classid = 'pg_class'::regclass AND d.objid = i.indrelid AND d.deptype = 'e')"
    )
}

/// A role without `pg_read_all_stats` sees only its own statements in the last two lists.
pub(super) fn sql(shape: &Shape) -> String {
    let schemas = foreign_schemas();
    let (unindexed, unused) = (unindexed(&schemas), unused(&schemas));
    let needed = [
        "dbid",
        "queryid",
        "query",
        "calls",
        "rows",
        "total_exec_time",
        "mean_exec_time",
    ];
    let statements = shape.statements("pg_stat_statements", &needed);
    let (ranked, total) = match statements {
        Some(view) => (
            format!(
                "SELECT queryid, query, calls, rows, total_exec_time, mean_exec_time,
    sum(total_exec_time) OVER () AS all_time
  FROM {}.pg_stat_statements
  WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database())
  ORDER BY total_exec_time DESC LIMIT 5",
                quote_ident(&view.schema)
            ),
            "(SELECT round(max(all_time))::bigint FROM ranked)",
        ),
        None => (
            "SELECT NULL::bigint AS queryid, NULL::text AS query, NULL::bigint AS calls,
    NULL::bigint AS rows, NULL::float8 AS total_exec_time, NULL::float8 AS mean_exec_time
  WHERE false"
                .into(),
            "NULL",
        ),
    };
    let tracked = i32::from(statements.is_some());
    let statements_reset = match shape.statements("pg_stat_statements_info", &["stats_reset"]) {
        Some(view) => format!(
            "(SELECT {} FROM {}.pg_stat_statements_info)",
            epoch("stats_reset"),
            quote_ident(&view.schema)
        ),
        None => "NULL".into(),
    };
    let reset = epoch("stats_reset");
    let (text, running) = (
        safe_text("query", STATEMENT_CHARS),
        safe_text("query", STATEMENT_CHARS),
    );
    let started = iso("query_start");
    format!(
        "\
WITH unindexed AS MATERIALIZED (
{unindexed}
), unused AS MATERIALIZED (
{unused}
), ranked AS MATERIALIZED (
  {ranked}
), running AS MATERIALIZED (
  SELECT pid, usename, application_name, query_start, query
  FROM pg_stat_activity
  WHERE state = 'active' AND backend_type = 'client backend' AND pid <> pg_backend_pid()
    AND datname = current_database() AND query_start < now() - interval '30 seconds'
)
SELECT json_build_object(
  'metrics', json_build_array(
    json_build_object('key', 'statsResetAt', 'value',
      (SELECT {reset} FROM pg_stat_database WHERE datname = current_database())),
    json_build_object('key', 'unindexedForeignKeys', 'value', (SELECT count(*) FROM unindexed)),
    json_build_object('key', 'unusedIndexes', 'value', (SELECT count(*) FROM unused)),
    json_build_object('key', 'unusedIndexBytes', 'value',
      (SELECT COALESCE(sum(bytes), 0)::bigint FROM unused)),
    json_build_object('key', 'longQueries', 'value', (SELECT count(*) FROM running)),
    json_build_object('key', 'statementsTracked', 'value', {tracked}),
    json_build_object('key', 'statementsMs', 'value', {total}),
    json_build_object('key', 'statementsResetAt', 'value', {statements_reset}),
    json_build_object('key', 'ownActivityOnly', 'value',
      (NOT pg_has_role('pg_read_all_stats', 'USAGE'))::int)
  ),
  'items', COALESCE((SELECT json_agg(item ORDER BY part, place) FROM (
{LARGEST}
    UNION ALL
    (SELECT json_build_object('kind', 'unindexedForeignKey', 'schema', schema, 'name', name,
      'details', json_build_object('constraint', conname, 'columns', columns::text,
        'targetSchema', target_schema, 'target', target)),
      2, row_number() OVER (ORDER BY rows DESC, schema, name, conname) AS place
    FROM unindexed ORDER BY place LIMIT {LISTED})
    UNION ALL
    (SELECT json_build_object('kind', 'unusedIndex', 'schema', schema, 'name', name,
      'details', json_build_object('table', table_name, 'bytes', bytes::text,
        'foreignKey', foreign_key::text)),
      3, row_number() OVER (ORDER BY bytes DESC, schema, name) AS place
    FROM unused ORDER BY place LIMIT {LISTED})
    UNION ALL
    SELECT json_build_object('kind', 'statement', 'name', COALESCE(queryid::text, ''),
      'details', json_build_object('statement', {text},
        'truncated', (length(query) > {STATEMENT_CHARS})::text, 'calls', calls::text,
        'rows', rows::text, 'totalMs', round(total_exec_time::numeric, 1)::text,
        'meanMs', round(mean_exec_time::numeric, 2)::text)),
      4, row_number() OVER (ORDER BY total_exec_time DESC)
    FROM ranked
    UNION ALL
    (SELECT json_build_object('kind', 'longQuery', 'name', pid::text,
      'details', json_build_object('statement', {running}, 'user', usename,
        'application', NULLIF(application_name, ''), 'startedAt', {started},
        'seconds', floor(extract(epoch FROM now() - query_start))::text)),
      5, row_number() OVER (ORDER BY query_start) AS place
    FROM running ORDER BY place LIMIT {LISTED})
  ) items), '[]')
)::text AS json"
    )
}

#[cfg(test)]
mod tests {
    use super::sql;
    use crate::overview::shape::Shape;
    use crate::overview::testing::{after, after_as, items, metric, names, seed_shape};
    use serde_json::Value;

    async fn read(setup: &str) -> Value {
        after(setup, &sql(&seed_shape().await)).await
    }

    fn ours(data: &Value, kind: &str) -> Vec<String> {
        let mut names = names(data, kind);
        names.retain(|name| name.starts_with("bizzi_"));
        names.sort();
        names
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn the_largest_tables_come_first() {
        let data = read(
            "CREATE TABLE public.bizzi_big AS \
               SELECT n, repeat('x', 500) AS filler FROM generate_series(1, 5000) n; \
             ANALYZE public.bizzi_big; \
             CREATE TABLE public.bizzi_small (one int)",
        )
        .await;
        let largest = items(&data, "largestTable");
        assert_eq!(largest.len(), 5);
        assert_eq!(largest[0]["name"], "bizzi_big");
        assert_eq!(largest[0]["details"]["rowsEstimate"], "5000");
        let bytes: i64 = largest[0]["details"]["bytes"]
            .as_str()
            .unwrap()
            .parse()
            .unwrap();
        assert!(bytes > 2_500_000);
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn foreign_keys_no_index_serves_are_reported_with_their_columns() {
        let data = read(
            "CREATE TABLE public.bizzi_target (a int, b int, PRIMARY KEY (a, b)); \
             CREATE TABLE public.bizzi_bare (x int, y int, \
               CONSTRAINT bizzi_bare_fk FOREIGN KEY (y, x) REFERENCES public.bizzi_target (a, b)); \
             CREATE TABLE public.bizzi_served (LIKE public.bizzi_bare); \
             ALTER TABLE public.bizzi_served \
               ADD FOREIGN KEY (y, x) REFERENCES public.bizzi_target (a, b); \
             CREATE INDEX ON public.bizzi_served (x, y); \
             CREATE TABLE public.bizzi_second (LIKE public.bizzi_bare, other int); \
             ALTER TABLE public.bizzi_second \
               ADD FOREIGN KEY (y, x) REFERENCES public.bizzi_target (a, b); \
             CREATE INDEX ON public.bizzi_second (other, x, y); \
             CREATE TABLE public.bizzi_not_null (LIKE public.bizzi_bare); \
             ALTER TABLE public.bizzi_not_null \
               ADD FOREIGN KEY (y, x) REFERENCES public.bizzi_target (a, b); \
             CREATE INDEX ON public.bizzi_not_null (y, x) WHERE y IS NOT NULL; \
             CREATE TABLE public.bizzi_partial (LIKE public.bizzi_bare); \
             ALTER TABLE public.bizzi_partial \
               ADD FOREIGN KEY (y, x) REFERENCES public.bizzi_target (a, b); \
             CREATE INDEX ON public.bizzi_partial (y, x) WHERE x > 5",
        )
        .await;
        assert_eq!(
            ours(&data, "unindexedForeignKey"),
            ["bizzi_bare", "bizzi_partial", "bizzi_second"]
        );
        let bare = items(&data, "unindexedForeignKey")
            .into_iter()
            .find(|item| item["name"] == "bizzi_bare")
            .unwrap();
        assert_eq!(bare["details"]["constraint"], "bizzi_bare_fk");
        assert_eq!(bare["details"]["columns"], "[\"y\", \"x\"]");
        assert_eq!(bare["details"]["target"], "bizzi_target");
        assert_eq!(
            metric(&data, "unindexedForeignKeys"),
            4,
            "with the one of public.todos"
        );
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_partitioned_tables_foreign_key_is_reported_once() {
        let data = read(
            "CREATE TABLE public.bizzi_parent (id int, user_id bigint REFERENCES public.users (id)) \
               PARTITION BY RANGE (id); \
             CREATE TABLE public.bizzi_part PARTITION OF public.bizzi_parent FOR VALUES FROM (0) TO (9)",
        )
        .await;
        assert_eq!(ours(&data, "unindexedForeignKey"), ["bizzi_parent"]);
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn indexes_never_used_are_reported_unless_they_enforce_something() {
        let data = read(
            "CREATE TABLE public.bizzi_t (id int PRIMARY KEY, code int UNIQUE, user_id bigint \
               REFERENCES public.users (id), note text); \
             CREATE INDEX bizzi_note ON public.bizzi_t (note); \
             CREATE INDEX bizzi_user ON public.bizzi_t (user_id)",
        )
        .await;
        assert_eq!(ours(&data, "unusedIndex"), ["bizzi_note", "bizzi_user"]);
        assert!(names(&data, "unusedIndex").contains(&"todos_due_on_idx".to_string()));
        for item in items(&data, "unusedIndex") {
            let serves = item["name"] == "bizzi_user";
            assert_eq!(item["details"]["foreignKey"], serves.to_string(), "{item}");
        }
        assert!(metric(&data, "unusedIndexBytes") > 0);
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_long_query_is_listed_with_who_runs_it() {
        let sql = sql(&seed_shape().await);
        let sooner = sql.replace("interval '30 seconds'", "interval '1 second'");
        assert_ne!(sooner, sql);
        let ours = |data: &Value| -> Vec<Value> {
            items(data, "longQuery")
                .into_iter()
                .filter(|item| item.to_string().contains("bizzi long query"))
                .cloned()
                .collect()
        };
        let looking = async {
            tokio::time::sleep(std::time::Duration::from_millis(2000)).await;
            tokio::join!(after("SELECT 1", &sooner), after("SELECT 1", &sql))
        };
        let (_, (found, not_yet)) = tokio::join!(
            after(
                "SELECT pg_sleep(4), 'bizzi long query'",
                "SELECT '{}' AS json"
            ),
            looking
        );
        assert!(ours(&not_yet).is_empty());
        let [long] = ours(&found).try_into().expect("one long query");
        assert_eq!(
            long["details"]["statement"].as_str().unwrap().trim(),
            "SELECT pg_sleep(4), 'bizzi long query'"
        );
        assert_eq!(long["details"]["user"], "postgres");
        assert!(long["name"].as_str().unwrap().parse::<u32>().is_ok());
        assert!(long["details"]["startedAt"].is_string());
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn without_the_extension_no_statement_is_listed() {
        let data = read("SELECT 1").await;
        assert_eq!(metric(&data, "statementsTracked"), 0);
        assert!(names(&data, "statement").is_empty());
        assert_eq!(metric(&data, "ownActivityOnly"), 0);
    }

    /// The seed's server does not load the library, so a table stands in for the view.
    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn the_statements_with_the_most_time_come_from_whatever_schema_has_them() {
        let data = after_as(
            "supabase_admin",
            "CREATE SCHEMA \"my \"\"ext\"\"\"; \
             CREATE TABLE \"my \"\"ext\"\"\".pg_stat_statements AS \
               SELECT d.oid AS dbid, n AS queryid, CASE n WHEN 6 THEN 'ALTER ROLE a PASSWORD ''x'' ' \
                 ELSE 'SELECT ' || n END AS query, 10::bigint AS calls, 20::bigint AS rows, \
                 n * 100.0::float8 AS total_exec_time, n * 10.0::float8 AS mean_exec_time \
               FROM generate_series(1::bigint, 6) n, pg_database d WHERE d.datname = 'postgres' \
               UNION ALL SELECT 1, 99, 'other database', 1, 1, 1e9, 1e9; \
             CREATE VIEW \"my \"\"ext\"\"\".pg_stat_statements_info AS \
               SELECT timestamptz '2026-01-01 00:00+00' AS stats_reset",
            &sql(&Shape::full()),
        )
        .await;
        assert_eq!(names(&data, "statement"), ["6", "5", "4", "3", "2"]);
        assert_eq!(metric(&data, "statementsMs"), 2100);
        assert_eq!(metric(&data, "statementsResetAt"), 1_767_225_600);
        let statements = items(&data, "statement");
        assert!(
            statements[0]["details"]["statement"].is_null(),
            "it holds a password"
        );
        assert_eq!(statements[1]["details"]["statement"], "SELECT 5");
        assert_eq!(statements[1]["details"]["totalMs"], "500.0");
        assert_eq!(statements[1]["details"]["meanMs"], "50.00");
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_role_that_sees_only_its_own_statements_is_flagged() {
        let sql = sql(&seed_shape().await);
        let data = after_as("supabase_admin", "SET LOCAL ROLE limited", &sql).await;
        assert_eq!(metric(&data, "ownActivityOnly"), 1);
    }
}
