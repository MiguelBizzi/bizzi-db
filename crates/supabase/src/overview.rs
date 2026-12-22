use std::collections::HashMap;

use db_core::{
    AdapterError, PlatformGroup, PlatformItem, PlatformMetric, PlatformOverview, PlatformSection,
};
use serde::de::DeserializeOwned;
use serde::Deserialize;

use crate::reader::CatalogReader;

const AUTH_SQL: &str = "\
SELECT json_build_object(
  'metrics', json_build_array(
    json_build_object('key', 'users', 'value', count(*)),
    json_build_object('key', 'confirmed', 'value',
      count(*) FILTER (WHERE email_confirmed_at IS NOT NULL)),
    json_build_object('key', 'anonymous', 'value', count(*) FILTER (WHERE is_anonymous)),
    json_build_object('key', 'sessions', 'value', (SELECT count(*) FROM auth.sessions)),
    json_build_object('key', 'signedInLast7Days', 'value',
      count(*) FILTER (WHERE last_sign_in_at >= now() - interval '7 days')),
    json_build_object('key', 'restricted', 'value',
      (row_security_active('auth.users') OR row_security_active('auth.sessions'))::int)
  ),
  'items', json_build_array()
)::text AS json
FROM auth.users";

/// `metadata` is client-supplied, so a size that is not a plain integer counts as 0 instead of
/// failing the cast, and the total is capped to what an i64 holds.
const STORAGE_SQL: &str = "\
WITH per_bucket AS (
  SELECT bucket_id, count(*) AS objects, sum(
    CASE WHEN metadata->>'size' ~ '^[0-9]{1,15}$' THEN (metadata->>'size')::bigint ELSE 0 END
  ) AS bytes
  FROM storage.objects
  GROUP BY bucket_id
)
SELECT json_build_object(
  'metrics', json_build_array(
    json_build_object('key', 'buckets', 'value', (SELECT count(*) FROM storage.buckets)),
    json_build_object('key', 'publicBuckets', 'value',
      (SELECT count(*) FROM storage.buckets WHERE public)),
    json_build_object('key', 'objects', 'value',
      (SELECT COALESCE(sum(objects), 0)::bigint FROM per_bucket)),
    json_build_object('key', 'totalBytes', 'value',
      (SELECT LEAST(COALESCE(sum(bytes), 0), 9223372036854775807)::bigint FROM per_bucket)),
    json_build_object('key', 'restricted', 'value',
      (row_security_active('storage.buckets') OR row_security_active('storage.objects'))::int)
  ),
  'items', COALESCE((
    SELECT json_agg(json_build_object(
      'kind', 'bucket', 'name', b.name,
      'details', json_strip_nulls(json_build_object(
        'id', b.id,
        'public', b.public::text,
        'fileSizeLimit', b.file_size_limit::text,
        'allowedMimeTypes', array_to_string(b.allowed_mime_types, ', '),
        'objects', COALESCE(p.objects, 0)::text))
    ) ORDER BY b.name)
    FROM storage.buckets b
    LEFT JOIN per_bucket p ON p.bucket_id = b.id
  ), '[]')
)::text AS json";

/// `direct` marks the tables added by name, the only ones `DROP TABLE` accepts. The view also lists
/// tables published through their schema or partitioned parent, and unless the publication publishes
/// via the partition root it lists a parent added by name only as its partitions.
const REALTIME_SQL: &str = "\
WITH direct AS (
  SELECT n.nspname AS schemaname, c.relname AS tablename
  FROM pg_publication_rel r
  JOIN pg_publication p ON p.oid = r.prpubid
  JOIN pg_class c ON c.oid = r.prrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE p.pubname = 'supabase_realtime'
), listed AS (
  SELECT schemaname, tablename FROM pg_publication_tables WHERE pubname = 'supabase_realtime'
  UNION
  SELECT schemaname, tablename FROM direct
)
SELECT json_build_object(
  'metrics', json_build_array(
    json_build_object('key', 'published', 'value', (SELECT count(*) FROM listed)),
    json_build_object('key', 'allTables', 'value',
      (SELECT count(*) FROM pg_publication WHERE pubname = 'supabase_realtime' AND puballtables)),
    json_build_object('key', 'exists', 'value',
      (SELECT count(*) FROM pg_publication WHERE pubname = 'supabase_realtime'))
  ),
  'items', COALESCE((
    SELECT json_agg(json_build_object(
      'kind', 'publishedTable', 'schema', l.schemaname, 'name', l.tablename,
      'details', json_build_object('direct', (EXISTS (
        SELECT 1 FROM direct d
        WHERE d.schemaname = l.schemaname AND d.tablename = l.tablename
      ))::text)
    ) ORDER BY l.schemaname, l.tablename)
    FROM listed l
  ), '[]')
)::text AS json";

/// PostgreSQL has no row security for a materialized view or a foreign table, so one is reported when
/// a role the project's API uses can read it.
const SECURITY_SQL: &str = "\
WITH found AS (
  SELECT CASE c.relkind WHEN 'v' THEN 'bypassView' WHEN 'm' THEN 'materializedView'
      WHEN 'f' THEN 'foreignTable' ELSE 'openTable' END AS kind,
    n.nspname AS schema, c.relname AS name
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND NOT EXISTS (
    SELECT 1 FROM pg_depend d
    WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e'
  ) AND (
    (c.relkind IN ('r', 'p') AND NOT c.relrowsecurity)
    OR (c.relkind = 'v' AND NOT EXISTS (
      SELECT 1 FROM pg_options_to_table(c.reloptions)
      WHERE option_name = 'security_invoker' AND option_value::boolean))
    OR (c.relkind IN ('m', 'f') AND EXISTS (
      SELECT 1 FROM pg_roles r
      WHERE r.rolname IN ('anon', 'authenticated')
        AND has_any_column_privilege(r.oid, c.oid, 'SELECT')))
  )
)
SELECT json_build_object(
  'metrics', json_build_array(
    json_build_object('key', 'openTables', 'value',
      count(*) FILTER (WHERE kind = 'openTable')),
    json_build_object('key', 'bypassViews', 'value',
      count(*) FILTER (WHERE kind = 'bypassView')),
    json_build_object('key', 'unprotected', 'value',
      count(*) FILTER (WHERE kind IN ('materializedView', 'foreignTable')))
  ),
  'items', COALESCE(json_agg(json_build_object(
    'kind', kind, 'schema', schema, 'name', name, 'details', json_build_object()
  ) ORDER BY schema, name), '[]')
)::text AS json
FROM found";

const EXTENSIONS_SQL: &str = "\
SELECT json_build_object(
  'metrics', json_build_array(json_build_object('key', 'installed', 'value', count(*))),
  'items', COALESCE(json_agg(json_build_object(
    'kind', 'extension', 'schema', n.nspname, 'name', e.extname,
    'details', json_build_object('version', e.extversion)
  ) ORDER BY n.nspname, e.extname), '[]')
)::text AS json
FROM pg_extension e
JOIN pg_namespace n ON n.oid = e.extnamespace";

/// A section's id and its statement, which returns one row with a `SectionData` as text.
type Section = (&'static str, &'static str);

const ESSENTIALS: &[Section] = &[
    ("auth", AUTH_SQL),
    ("storage", STORAGE_SQL),
    ("realtime", REALTIME_SQL),
    ("security", SECURITY_SQL),
    ("extensions", EXTENSIONS_SQL),
];

fn sections(group: PlatformGroup) -> &'static [Section] {
    match group {
        PlatformGroup::Essentials => ESSENTIALS,
        PlatformGroup::Details => &[],
    }
}

#[derive(Deserialize)]
struct SectionData {
    metrics: Vec<PlatformMetric>,
    items: Vec<PlatformItem>,
}

/// Every section in one statement, keyed by id: a read for each costs about five times the round
/// trips.
fn combined_sql(sections: &[Section]) -> String {
    let sections = sections
        .iter()
        .map(|(id, sql)| format!("'{id}', ({sql})::json"))
        .collect::<Vec<_>>()
        .join(", ");
    format!("SELECT json_build_object({sections})::text AS json")
}

async fn read_as<T: DeserializeOwned>(
    reader: &CatalogReader,
    sql: &str,
) -> Result<T, AdapterError> {
    let value = reader.read(sql).await?;
    serde_json::from_value(value).map_err(|error| AdapterError::msg(error.to_string()))
}

/// In the order of `sections`.
async fn combined(
    reader: &CatalogReader,
    sections: &[Section],
) -> Result<Vec<SectionData>, AdapterError> {
    let mut data: HashMap<String, SectionData> = read_as(reader, &combined_sql(sections)).await?;
    sections
        .iter()
        .map(|(id, _)| {
            data.remove(*id)
                .ok_or_else(|| AdapterError::msg(format!("no {id} section")))
        })
        .collect()
}

/// Gives each section its own time limit and error, in the order of `sections`.
/// Stops at the first read without an answer: the next ones would each wait as long.
async fn one_by_one(
    reader: &CatalogReader,
    sections: &[Section],
) -> Result<Vec<Result<SectionData, String>>, AdapterError> {
    let mut results = Vec::with_capacity(sections.len());
    for (_, sql) in sections {
        match read_as(reader, sql).await {
            Err(error) if reader.got_no_answer(&error) => return Err(error),
            result => results.push(result.map_err(|error| error.to_string())),
        }
    }
    // A refused sign-in, for example, is not about any section.
    if let Some(Err(first)) = results.first() {
        if results
            .iter()
            .all(|result| result.as_ref().err() == Some(first))
        {
            return Err(AdapterError::msg(first.clone()));
        }
    }
    Ok(results)
}

/// Fails as a whole when the server gives no answer, so that the caller can keep an earlier one.
pub(crate) async fn read(
    reader: &CatalogReader,
    group: PlatformGroup,
) -> Result<PlatformOverview, AdapterError> {
    let sections = sections(group);
    if sections.is_empty() {
        return Ok(PlatformOverview {
            sections: Vec::new(),
        });
    }
    let results = match combined(reader, sections).await {
        Ok(data) => data.into_iter().map(Ok).collect(),
        Err(error) if reader.got_no_answer(&error) => return Err(error),
        Err(_) => one_by_one(reader, sections).await?,
    };
    let sections = sections
        .iter()
        .zip(results)
        .map(|((id, _), result)| {
            let (error, metrics, items) = match result {
                Ok(data) => (None, data.metrics, data.items),
                Err(error) => (Some(error), Vec::new(), Vec::new()),
            };
            PlatformSection {
                id: (*id).into(),
                error,
                metrics,
                items,
            }
        })
        .collect();
    Ok(PlatformOverview { sections })
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::{Arc, Mutex};

    use db_core::{
        Adapter, ConnectConfig, DatabaseDialect, PlatformGroup, PlatformMetric, PlatformOverview,
        PlatformSection, SslMode,
    };
    use serde_json::{json, Value};

    use tokio::net::TcpListener;

    use super::{
        combined, one_by_one, AUTH_SQL, ESSENTIALS, EXTENSIONS_SQL, REALTIME_SQL, SECURITY_SQL,
        STORAGE_SQL,
    };
    use crate::endpoint::timed_out;
    use crate::reader::tests::{reader, seed_reader, silent_reader};
    use crate::reader::CatalogReader;
    use crate::session::fake::{Answers, FakeSession};
    use crate::SupabaseAdapter;

    async fn try_read(reader: &CatalogReader) -> Result<PlatformOverview, String> {
        super::read(reader, PlatformGroup::Essentials)
            .await
            .map_err(|error| error.to_string())
    }

    async fn read(reader: &CatalogReader) -> PlatformOverview {
        try_read(reader).await.expect("overview")
    }

    fn answer(key: &str) -> Result<Value, String> {
        let data = json!({
            "metrics": [{ "key": key, "value": 1 }],
            "items": [{ "kind": "thing", "name": key, "details": {} }]
        });
        Ok(json!([{ "json": data.to_string() }]))
    }

    fn answers(auth: Result<Value, String>) -> Answers {
        vec![
            ("auth.users", auth),
            ("storage.buckets", answer("buckets")),
            ("supabase_realtime", answer("published")),
            ("relrowsecurity", answer("openTables")),
            ("pg_extension", answer("installed")),
        ]
    }

    const TIMED_OUT: &str = "canceling statement due to statement timeout";
    const UNREACHED: &str = "Could not reach the server: Connection refused (os error 61)";

    fn combined_answer() -> Result<Value, String> {
        let data: serde_json::Map<String, Value> = ORDER
            .iter()
            .map(|id| {
                let section = json!({ "metrics": [{ "key": id, "value": 1 }], "items": [] });
                (id.to_string(), section)
            })
            .collect();
        Ok(json!([{ "json": Value::Object(data).to_string() }]))
    }

    fn each_section() -> [Result<Value, String>; 5] {
        ["users", "buckets", "published", "openTables", "installed"].map(answer)
    }

    fn scripted(script: impl IntoIterator<Item = Result<Value, String>>) -> FakeSession {
        FakeSession {
            script: Mutex::new(script.into_iter().collect()),
            ..FakeSession::default()
        }
    }

    fn errors(sections: &[PlatformSection]) -> Vec<Option<&str>> {
        sections
            .iter()
            .map(|section| section.error.as_deref())
            .collect()
    }

    #[tokio::test]
    async fn a_healthy_overview_takes_one_read() {
        let fake = scripted([combined_answer()]);
        let calls = fake.calls.clone();
        let sections = read(&reader(fake)).await.sections;
        assert_eq!(ids(&sections), ORDER);
        assert_eq!(errors(&sections), [None; 5]);
        for (section, id) in sections.iter().zip(ORDER) {
            assert_eq!(section.metrics[0].key, id);
        }
        let calls = calls.lock().unwrap();
        assert_eq!(calls.len(), 1);
        for sql in [
            AUTH_SQL,
            STORAGE_SQL,
            REALTIME_SQL,
            SECURITY_SQL,
            EXTENSIONS_SQL,
        ] {
            assert!(calls[0].contains(sql), "{sql}");
        }
    }

    #[tokio::test]
    async fn a_combined_read_that_times_out_on_the_server_is_read_section_by_section() {
        let fake = scripted(std::iter::once(Err(TIMED_OUT.into())).chain(each_section()));
        let calls = fake.calls.clone();
        let sections = read(&reader(fake)).await.sections;
        assert_eq!(errors(&sections), [None; 5]);
        assert_eq!(sections[4].items[0].name, "installed");
        assert_eq!(calls.lock().unwrap().len(), 6);
    }

    #[tokio::test]
    async fn an_unreachable_server_is_not_asked_again_for_each_section() {
        let fake = scripted([Err(UNREACHED.into())]);
        let calls = fake.calls.clone();
        assert_eq!(try_read(&reader(fake)).await, Err(UNREACHED.into()));
        assert_eq!(calls.lock().unwrap().len(), 1);
    }

    #[tokio::test]
    async fn a_server_lost_between_sections_fails_the_overview_at_once() {
        let [auth, ..] = each_section();
        let fake = scripted([Err(TIMED_OUT.into()), auth, Err(UNREACHED.into())]);
        let calls = fake.calls.clone();
        assert_eq!(try_read(&reader(fake)).await, Err(UNREACHED.into()));
        assert_eq!(calls.lock().unwrap().len(), 3);
    }

    #[tokio::test]
    async fn a_silent_server_is_waited_for_once() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let silent = silent_reader(listener.local_addr().unwrap().port());
        let accepted = Arc::new(AtomicUsize::new(0));
        let counter = accepted.clone();
        let server = tokio::spawn(async move {
            let mut held = Vec::new();
            loop {
                held.push(listener.accept().await.unwrap());
                counter.fetch_add(1, Ordering::SeqCst);
            }
        });
        let overview = try_read(&silent).await;
        server.abort();
        assert_eq!(overview, Err(timed_out("127.0.0.1")));
        assert_eq!(accepted.load(Ordering::SeqCst), 1);
    }

    fn ids(sections: &[PlatformSection]) -> Vec<&str> {
        sections.iter().map(|section| section.id.as_str()).collect()
    }

    const ORDER: [&str; 5] = ["auth", "storage", "realtime", "security", "extensions"];

    #[tokio::test]
    async fn a_failed_section_leaves_the_others_filled() {
        let fake = FakeSession {
            answers: answers(Err("permission denied for schema auth".into())),
            ..FakeSession::default()
        };
        let calls = fake.calls.clone();
        let sections = read(&reader(fake)).await.sections;
        assert_eq!(calls.lock().unwrap().len(), 6);
        assert_eq!(ids(&sections), ORDER);
        assert_eq!(
            sections[0].error.as_deref(),
            Some("permission denied for schema auth")
        );
        assert!(sections[0].metrics.is_empty() && sections[0].items.is_empty());
        for (section, key) in
            sections[1..]
                .iter()
                .zip(["buckets", "published", "openTables", "installed"])
        {
            assert_eq!(section.error, None, "{}", section.id);
            assert_eq!(
                section.metrics,
                [PlatformMetric {
                    key: key.into(),
                    value: 1
                }]
            );
            assert_eq!(section.items[0].name, key);
        }
    }

    #[tokio::test]
    async fn an_error_shared_by_every_section_fails_the_overview() {
        const REFUSED: &str = "FATAL 53300: sorry, too many clients already";
        let fake = scripted((0..6).map(|_| Err(REFUSED.into())));
        assert_eq!(try_read(&reader(fake)).await, Err(REFUSED.into()));
    }

    #[tokio::test]
    async fn every_section_is_listed_when_none_can_be_read() {
        let sections = read(&reader(FakeSession::default())).await.sections;
        assert_eq!(ids(&sections), ORDER);
        assert!(sections.iter().all(|section| section.error.is_some()));
    }

    /// The rows `sql` reads after `setup`, which is rolled back.
    async fn after(setup: &str, sql: &str) -> Value {
        after_as("postgres", setup, sql).await
    }

    /// Like `after`, signed in as `user`, whose password is the seed's `postgres`.
    async fn after_as(user: &str, setup: &str, sql: &str) -> Value {
        let var = |name: &str, default: &str| {
            std::env::var(format!("TEST_SUPABASE_{name}")).unwrap_or_else(|_| default.into())
        };
        let session = SupabaseAdapter
            .connect(&ConnectConfig {
                dialect: DatabaseDialect::Supabase,
                host: var("HOST", "127.0.0.1"),
                port: var("PORT", "5434").parse().expect("TEST_SUPABASE_PORT"),
                database: var("DB", "postgres"),
                user: if user == "postgres" {
                    var("USER", user)
                } else {
                    var("ADMIN_USER", user)
                },
                password: var("PASSWORD", "postgres"),
                ssl_mode: SslMode::Disabled,
                pool_size: 1,
                params: Default::default(),
            })
            .await
            .expect("connect to the Supabase seed");
        let script = format!("BEGIN; {setup}; {sql}; ROLLBACK;");
        let results = session.execute(&script, None).await.expect("execute");
        if let Some(error) = results.iter().find_map(|result| result.error.as_ref()) {
            panic!("{error}");
        }
        let cell = results
            .iter()
            .find_map(|result| result.rows.as_ref()?.first()?.get("json")?.as_str())
            .expect("a json row");
        serde_json::from_str(cell).expect("json")
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn an_object_without_a_numeric_size_counts_as_zero_bytes() {
        let data = after(
            "INSERT INTO storage.objects (bucket_id, name, metadata) VALUES \
             ('mock-public', 'bizzi/none', NULL), \
             ('mock-public', 'bizzi/absent', '{}'), \
             ('mock-public', 'bizzi/text', '{\"size\": \"big\"}'), \
             ('mock-public', 'bizzi/huge', '{\"size\": 99999999999999999999}')",
            STORAGE_SQL,
        )
        .await;
        assert_eq!(data["metrics"][2], json!({ "key": "objects", "value": 7 }));
        assert_eq!(
            data["metrics"][3],
            json!({ "key": "totalBytes", "value": 600 })
        );
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_publication_for_all_tables_is_reported() {
        // Only a superuser may publish every table.
        let data = after_as(
            "supabase_admin",
            "DROP PUBLICATION supabase_realtime; \
             CREATE PUBLICATION supabase_realtime FOR ALL TABLES",
            REALTIME_SQL,
        )
        .await;
        assert_eq!(metric(&data, "exists"), 1);
        assert_eq!(metric(&data, "allTables"), 1);
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_missing_publication_publishes_nothing() {
        let data = after("DROP PUBLICATION supabase_realtime", REALTIME_SQL).await;
        assert_eq!(
            data,
            json!({
                "metrics": [
                    { "key": "published", "value": 0 },
                    { "key": "allTables", "value": 0 },
                    { "key": "exists", "value": 0 }
                ],
                "items": []
            })
        );
    }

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
            SECURITY_SQL,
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
            SECURITY_SQL,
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
    async fn the_combined_statement_answers_as_the_separate_ones_do() {
        let reader = seed_reader("postgres");
        let together = combined(&reader, ESSENTIALS).await.expect("combined");
        let apart = one_by_one(&reader, ESSENTIALS).await.expect("apart");
        assert_eq!(together.len(), apart.len());
        for (together, apart) in together.into_iter().zip(apart) {
            let apart = apart.expect("a section");
            assert_eq!(together.metrics, apart.metrics);
            assert_eq!(together.items, apart.items);
        }
    }

    #[test]
    fn storage_objects_are_read_once() {
        assert_eq!(STORAGE_SQL.matches("FROM storage.objects").count(), 1);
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
            SECURITY_SQL,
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
    async fn only_sign_ins_from_the_last_seven_days_are_counted() {
        let data = after(
            "UPDATE auth.users SET last_sign_in_at = NULL; \
             UPDATE auth.users SET last_sign_in_at = now() - interval '6 days' \
               WHERE id = (SELECT id FROM auth.users ORDER BY id LIMIT 1); \
             UPDATE auth.users SET last_sign_in_at = now() - interval '8 days' \
               WHERE id = (SELECT id FROM auth.users ORDER BY id OFFSET 1 LIMIT 1)",
            AUTH_SQL,
        )
        .await;
        assert_eq!(
            data["metrics"][4],
            json!({ "key": "signedInLast7Days", "value": 1 })
        );
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_bucket_with_limits_reports_them() {
        let data = after(
            "UPDATE storage.buckets SET file_size_limit = 1048576, \
             allowed_mime_types = ARRAY['image/png', 'image/jpeg'] WHERE id = 'mock-public'",
            STORAGE_SQL,
        )
        .await;
        let bucket = data["items"]
            .as_array()
            .expect("items")
            .iter()
            .find(|item| item["name"] == "mock-public")
            .expect("the seeded bucket");
        assert_eq!(bucket["details"]["id"], "mock-public");
        assert_eq!(bucket["details"]["fileSizeLimit"], "1048576");
        assert_eq!(
            bucket["details"]["allowedMimeTypes"],
            "image/png, image/jpeg"
        );
    }

    fn metric(data: &Value, key: &str) -> i64 {
        data["metrics"]
            .as_array()
            .expect("metrics")
            .iter()
            .find(|metric| metric["key"] == key)
            .and_then(|metric| metric["value"].as_i64())
            .unwrap_or_else(|| panic!("no metric {key} in {data}"))
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn only_tables_added_by_name_are_marked_as_direct() {
        // Only a superuser may publish a whole schema.
        let data = after_as(
            "supabase_admin",
            "CREATE SCHEMA bizzi_s; \
             CREATE TABLE bizzi_s.through_schema (id int); \
             CREATE TABLE public.bizzi_parent (id int) PARTITION BY RANGE (id); \
             CREATE TABLE public.bizzi_part PARTITION OF public.bizzi_parent \
               FOR VALUES FROM (0) TO (10); \
             ALTER PUBLICATION supabase_realtime ADD TABLES IN SCHEMA bizzi_s; \
             ALTER PUBLICATION supabase_realtime ADD TABLE public.bizzi_parent",
            REALTIME_SQL,
        )
        .await;
        assert_eq!(metric(&data, "exists"), 1);
        let published: Vec<_> = data["items"]
            .as_array()
            .expect("items")
            .iter()
            .map(|item| {
                (
                    item["name"].as_str().expect("name"),
                    item["details"]["direct"].as_str(),
                )
            })
            .collect();
        assert_eq!(
            published,
            [
                ("through_schema", Some("false")),
                ("bizzi_parent", Some("true")),
                ("bizzi_part", Some("false")),
                ("todos", Some("true"))
            ]
        );
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_role_subject_to_row_security_is_flagged() {
        const AS_LIMITED_READER: &str = "\
            CREATE ROLE bizzi_rls NOLOGIN; \
            GRANT USAGE ON SCHEMA auth, storage TO bizzi_rls; \
            GRANT SELECT ON auth.users, auth.sessions, storage.buckets, storage.objects \
              TO bizzi_rls; \
            SET LOCAL ROLE bizzi_rls";
        for (sql, rows) in [(AUTH_SQL, "users"), (STORAGE_SQL, "objects")] {
            let limited = after_as("supabase_admin", AS_LIMITED_READER, sql).await;
            assert_eq!(metric(&limited, "restricted"), 1, "{rows}");
            assert_eq!(metric(&limited, rows), 0);
            let owner = after("SELECT 1", sql).await;
            assert_eq!(metric(&owner, "restricted"), 0, "{rows}");
        }
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_partitioned_table_added_by_name_is_listed_once() {
        const SETUP: &str = "\
            CREATE TABLE public.bizzi_parent (id int) PARTITION BY RANGE (id); \
            CREATE TABLE public.bizzi_part PARTITION OF public.bizzi_parent \
              FOR VALUES FROM (0) TO (10); \
            CREATE TABLE public.bizzi_unpublished (id int) PARTITION BY RANGE (id); \
            ALTER PUBLICATION supabase_realtime ADD TABLE public.bizzi_parent";
        const VIA_ROOT: &str =
            "ALTER PUBLICATION supabase_realtime SET (publish_via_partition_root = true)";
        for (setup, expected) in [
            (
                SETUP.to_string(),
                &["bizzi_parent", "bizzi_part", "todos"][..],
            ),
            (format!("{SETUP}; {VIA_ROOT}"), &["bizzi_parent", "todos"]),
        ] {
            let data = after(&setup, REALTIME_SQL).await;
            let names: Vec<_> = data["items"]
                .as_array()
                .expect("items")
                .iter()
                .map(|item| item["name"].as_str().expect("name"))
                .collect();
            assert_eq!(names, expected);
            assert_eq!(metric(&data, "published"), expected.len() as i64);
        }
    }
}
