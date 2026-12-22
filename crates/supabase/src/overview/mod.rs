use std::collections::{BTreeMap, HashMap};
use std::sync::{Mutex, PoisonError};

use db_core::{
    AdapterError, PlatformGroup, PlatformItem, PlatformMetric, PlatformOverview, PlatformSection,
};
use db_postgres::ReadFailure;
use serde::de::DeserializeOwned;
use serde::Deserialize;

use crate::reader::CatalogReader;

mod api;
mod auth;
mod extensions;
pub(crate) mod find;
mod jobs;
mod literals;
mod performance;
mod project;
mod realtime;
mod security;
mod shape;
mod sql;
mod storage;
#[cfg(test)]
mod testing;
mod vault;

use shape::{Shape, SHAPE_SQL};

/// For something the project has and the role cannot read.
const UNREADABLE_SQL: &str = "\
SELECT json_build_object(
  'metrics', json_build_array(json_build_object('key', 'unreadable', 'value', 1)),
  'items', '[]'::json
)::text AS json";

const MEGABYTE: i64 = 1024 * 1024;
/// About 30,000 users or 75,000 files, which are counted in a few hundredths of a second.
const QUICK_SCAN: i64 = 32 * MEGABYTE;
/// Reading more than this from a small instance's disk can take longer than a read may.
const LONGEST_SCAN: i64 = 256 * MEGABYTE;

/// The sizes of the tables a section counts, as a sum, for which it counts them. `auth` and
/// `storage` are in both groups: the essentials count small tables, and the details larger ones.
#[derive(Clone, Copy)]
struct Scan {
    above: i64,
    up_to: i64,
}

const QUICK: Scan = Scan {
    above: -1,
    up_to: QUICK_SCAN,
};
const LONG: Scan = Scan {
    above: QUICK_SCAN,
    up_to: LONGEST_SCAN,
};

impl Scan {
    /// One row: whether to count, whether the tables are too large to, and the planner's estimate
    /// of the rows in the first table.
    fn sql(self, tables: &[&str]) -> String {
        let bytes = tables
            .iter()
            .map(|table| format!("pg_relation_size('{table}')"))
            .collect::<Vec<_>>()
            .join(" + ");
        let (first, above, up_to) = (tables[0], self.above, self.up_to);
        format!(
            "SELECT bytes > {above} AND bytes <= {up_to} AS allowed, bytes > {up_to} AS beyond,
    (SELECT CASE WHEN reltuples >= 0 THEN reltuples::bigint END FROM pg_class
     WHERE oid = '{first}'::regclass) AS estimate
  FROM (SELECT {bytes} AS bytes) size"
        )
    }
}

/// A section's id and its statement, which returns one row with a `SectionData` as text.
type Section = (&'static str, String);

fn sections(group: PlatformGroup, shape: &Shape) -> Vec<Section> {
    match group {
        PlatformGroup::Essentials => vec![
            ("project", project::sql(shape)),
            ("auth", auth::sql(shape, QUICK)),
            ("storage", storage::sql(shape, QUICK)),
            ("realtime", realtime::SQL.into()),
            ("security", security::SQL.into()),
            ("extensions", extensions::SQL.into()),
        ],
        PlatformGroup::Details => {
            let mut sections = vec![
                ("performance", performance::sql(shape)),
                ("api", api::SQL.into()),
            ];
            sections.extend(jobs::sql(shape).map(|sql| ("jobs", sql)));
            sections.extend(vault::sql(shape).map(|sql| ("vault", sql)));
            // A role that cannot read these is told so by the essentials.
            if shape.has("auth", "users", &["id"]) {
                sections.push(("auth", auth::sql(shape, LONG)));
            }
            if shape.has("storage", "objects", &["bucket_id"]) {
                sections.push(("storage", storage::sql(shape, LONG)));
            }
            sections
        }
    }
}

#[derive(Deserialize)]
struct SectionData {
    metrics: Vec<Metric>,
    items: Vec<Item>,
}

/// One without a value is not known, and is left out.
#[derive(Deserialize)]
struct Metric {
    key: String,
    value: Option<i64>,
}

#[derive(Deserialize)]
struct Item {
    kind: String,
    schema: Option<String>,
    name: String,
    details: BTreeMap<String, Option<String>>,
}

impl SectionData {
    fn into_parts(self) -> (Vec<PlatformMetric>, Vec<PlatformItem>) {
        let metrics = self
            .metrics
            .into_iter()
            .filter_map(|Metric { key, value }| Some(PlatformMetric { key, value: value? }));
        let items = self.items.into_iter().map(|item| {
            let running = item.kind == "longQuery";
            let shown = |key: &str, value: String| match key {
                "statement" if running => literals::without_literals(&value),
                _ => value,
            };
            PlatformItem {
                kind: item.kind,
                schema: item.schema,
                name: item.name,
                details: item
                    .details
                    .into_iter()
                    .filter_map(|(key, value)| {
                        let value = shown(&key, value?);
                        Some((key, value))
                    })
                    .collect(),
            }
        });
        (metrics.collect(), items.collect())
    }
}

#[derive(Deserialize)]
struct Combined {
    shape: Shape,
    sections: HashMap<String, SectionData>,
}

/// Every section in one statement, keyed by id: a read for each costs about five times the round
/// trips. It also reads the shape again, which tells whether the one it was composed from is old.
fn combined_sql(sections: &[Section]) -> String {
    let sections = sections
        .iter()
        .map(|(id, sql)| format!("'{id}', ({sql})::json"))
        .collect::<Vec<_>>()
        .join(", ");
    format!(
        "SELECT json_build_object('sections', json_build_object({sections}), \
         'shape', ({SHAPE_SQL})::json)::text AS json"
    )
}

async fn read_as<T: DeserializeOwned>(
    reader: &CatalogReader,
    sql: &str,
    params: &[&str],
) -> Result<T, ReadFailure> {
    let value = reader.read_with(sql, params).await?;
    serde_json::from_value(value)
        .map_err(|error| ReadFailure::Refused(AdapterError::msg(error.to_string())))
}

/// In the order of `sections`.
async fn combined(
    reader: &CatalogReader,
    sections: &[Section],
) -> Result<(Shape, Vec<SectionData>), ReadFailure> {
    let mut answer: Combined = read_as(reader, &combined_sql(sections), &[]).await?;
    let data = sections
        .iter()
        .map(|(id, _)| {
            answer
                .sections
                .remove(*id)
                .ok_or_else(|| ReadFailure::Refused(AdapterError::msg(format!("no {id} section"))))
        })
        .collect::<Result<_, _>>()?;
    Ok((answer.shape, data))
}

/// Gives each section its own time limit and error, in the order of `sections`.
/// Stops at the first read without an answer: the next ones would each wait as long.
async fn one_by_one(
    reader: &CatalogReader,
    sections: &[Section],
) -> Result<Vec<Result<SectionData, String>>, AdapterError> {
    let mut results = Vec::with_capacity(sections.len());
    for (_, sql) in sections {
        match read_as(reader, sql, &[]).await {
            Err(ReadFailure::Disconnected(error)) => return Err(error),
            Err(ReadFailure::Refused(error)) => results.push(Err(error.to_string())),
            Ok(data) => results.push(Ok(data)),
        }
    }
    // An error that several sections share, all of them, is not about any section.
    if let [Err(first), others @ ..] = results.as_slice() {
        if !others.is_empty()
            && others
                .iter()
                .all(|result| result.as_ref().err() == Some(first))
        {
            return Err(AdapterError::msg(first.clone()));
        }
    }
    Ok(results)
}

/// The shape each session last saw. Both groups use it, so the first of them pays for reading it.
#[derive(Default)]
pub(crate) struct KnownShape(Mutex<Option<Shape>>);

impl KnownShape {
    fn get(&self) -> Option<Shape> {
        self.0
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clone()
    }

    fn set(&self, shape: Shape) {
        *self.0.lock().unwrap_or_else(PoisonError::into_inner) = Some(shape);
    }

    /// Without an answer about it, nothing optional is read.
    async fn read(&self, reader: &CatalogReader) -> Result<Shape, AdapterError> {
        match read_as::<Shape>(reader, SHAPE_SQL, &[]).await {
            Ok(shape) => {
                self.set(shape.clone());
                Ok(shape)
            }
            Err(ReadFailure::Disconnected(error)) => Err(error),
            Err(ReadFailure::Refused(_)) => Ok(Shape::default()),
        }
    }
}

/// Fails as a whole when the server gives no answer, so that the caller can keep an earlier one.
pub(crate) async fn read(
    reader: &CatalogReader,
    known: &KnownShape,
    group: PlatformGroup,
) -> Result<PlatformOverview, AdapterError> {
    let shape = match known.get() {
        Some(shape) => shape,
        None => known.read(reader).await?,
    };
    let mut asked = sections(group, &shape);
    let mut answer = combined(reader, &asked).await;
    if let Ok((current, _)) = &answer {
        if *current != shape {
            known.set(current.clone());
            asked = sections(group, current);
            answer = combined(reader, &asked).await;
        }
    }
    let results = match answer {
        Ok((_, data)) => data.into_iter().map(Ok).collect(),
        Err(ReadFailure::Disconnected(error)) => return Err(error),
        Err(ReadFailure::Refused(_)) => {
            // It may have named something that is gone.
            asked = sections(group, &known.read(reader).await?);
            one_by_one(reader, &asked).await?
        }
    };
    let sections = asked
        .into_iter()
        .zip(results)
        .map(|((id, _), result)| {
            let (error, (metrics, items)) = match result {
                Ok(data) => (None, data.into_parts()),
                Err(error) => (Some(error), Default::default()),
            };
            PlatformSection {
                id: id.into(),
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

    use db_core::{PlatformGroup, PlatformMetric, PlatformOverview, PlatformSection};
    use serde_json::{json, Value};

    use tokio::net::TcpListener;

    use super::shape::{Shape, SHAPE_SQL};
    use super::sql::SECRET_PATTERN;
    use super::testing::seed_shape;
    use super::{combined, combined_sql, one_by_one, sections, KnownShape};
    use crate::endpoint::timed_out;
    use crate::reader::tests::{reader, seed_reader, silent_reader};
    use crate::reader::CatalogReader;
    use crate::session::fake::{Answers, FakeSession, GONE};

    async fn try_read(reader: &CatalogReader) -> Result<PlatformOverview, String> {
        read_group(reader, &known(Shape::default()), PlatformGroup::Essentials).await
    }

    async fn read_group(
        reader: &CatalogReader,
        shape: &KnownShape,
        group: PlatformGroup,
    ) -> Result<PlatformOverview, String> {
        super::read(reader, shape, group)
            .await
            .map_err(|error| error.to_string())
    }

    fn known(shape: Shape) -> KnownShape {
        KnownShape(Mutex::new(Some(shape)))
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
            // Ahead of the others, whose tables it names.
            ("'relations'", no_shape()),
            ("pg_postmaster_start_time", answer("startedAt")),
            ("auth.users", auth),
            ("storage.buckets", answer("buckets")),
            ("supabase_realtime", answer("published")),
            ("relrowsecurity", answer("openTables")),
            ("pg_extension", answer("installed")),
        ]
    }

    const TIMED_OUT: &str = "canceling statement due to statement timeout";
    /// What the test reader says once its fake connection is gone, as no server listens on its port.
    const UNREACHED: &str = "Could not reach the server: ";

    fn no_shape() -> Result<Value, String> {
        let shape = json!({ "relations": [], "statementsLoaded": false });
        Ok(json!([{ "json": shape.to_string() }]))
    }

    fn combined_answer() -> Result<Value, String> {
        combined_answer_from(json!({ "relations": [], "statementsLoaded": false }))
    }

    fn combined_answer_from(shape: Value) -> Result<Value, String> {
        let data: serde_json::Map<String, Value> = ORDER
            .iter()
            .map(|id| {
                let section = json!({ "metrics": [{ "key": id, "value": 1 }], "items": [] });
                (id.to_string(), section)
            })
            .collect();
        let answer = json!({ "sections": data, "shape": shape });
        Ok(json!([{ "json": answer.to_string() }]))
    }

    fn each_section() -> [Result<Value, String>; 6] {
        [
            "startedAt",
            "users",
            "buckets",
            "published",
            "openTables",
            "installed",
        ]
        .map(answer)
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
        let read = read(&reader(fake)).await.sections;
        assert_eq!(ids(&read), ORDER);
        assert_eq!(errors(&read), [None; 6]);
        for (section, id) in read.iter().zip(ORDER) {
            assert_eq!(section.metrics[0].key, id);
        }
        let calls = calls.lock().unwrap();
        assert_eq!(calls.len(), 1);
        for (_, sql) in sections(PlatformGroup::Essentials, &Shape::default()) {
            assert!(calls[0].contains(&sql), "{sql}");
        }
    }

    #[tokio::test]
    async fn a_combined_read_that_times_out_on_the_server_is_read_section_by_section() {
        let fake = scripted(
            [Err(TIMED_OUT.into()), no_shape()]
                .into_iter()
                .chain(each_section()),
        );
        let calls = fake.calls.clone();
        let sections = read(&reader(fake)).await.sections;
        assert_eq!(errors(&sections), [None; 6]);
        assert_eq!(sections[5].items[0].name, "installed");
        assert_eq!(calls.lock().unwrap().len(), 8);
    }

    #[tokio::test]
    async fn an_unreachable_server_is_not_asked_again_for_each_section() {
        let fake = scripted([Err(GONE.into())]);
        let calls = fake.calls.clone();
        let error = try_read(&reader(fake)).await.unwrap_err();
        assert!(error.starts_with(UNREACHED), "{error}");
        assert_eq!(calls.lock().unwrap().len(), 1);
    }

    #[tokio::test]
    async fn a_server_lost_between_sections_fails_the_overview_at_once() {
        let [project, ..] = each_section();
        let fake = scripted([Err(TIMED_OUT.into()), no_shape(), project, Err(GONE.into())]);
        let calls = fake.calls.clone();
        let error = try_read(&reader(fake)).await.unwrap_err();
        assert!(error.starts_with(UNREACHED), "{error}");
        assert_eq!(calls.lock().unwrap().len(), 4);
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

    const ORDER: [&str; 6] = [
        "project",
        "auth",
        "storage",
        "realtime",
        "security",
        "extensions",
    ];

    #[tokio::test]
    async fn a_failed_section_leaves_the_others_filled() {
        let fake = FakeSession {
            answers: answers(Err("permission denied for schema auth".into())),
            ..FakeSession::default()
        };
        let calls = fake.calls.clone();
        let sections = read(&reader(fake)).await.sections;
        assert_eq!(calls.lock().unwrap().len(), 8);
        assert_eq!(ids(&sections), ORDER);
        assert_eq!(sections[0].error, None);
        assert_eq!(
            sections[1].error.as_deref(),
            Some("permission denied for schema auth")
        );
        assert!(sections[1].metrics.is_empty() && sections[1].items.is_empty());
        for (section, key) in
            sections[2..]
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
        let fake = scripted((0..8).map(|_| Err(TIMED_OUT.into())));
        assert_eq!(try_read(&reader(fake)).await, Err(TIMED_OUT.into()));
    }

    #[tokio::test]
    async fn the_error_of_a_lone_section_stays_with_it() {
        let fake = scripted([Err(TIMED_OUT.into())]);
        let lone = [("performance", "SELECT 1".to_string())];
        let results = one_by_one(&reader(fake), &lone).await.expect("an answer");
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].as_ref().err().unwrap(), TIMED_OUT);
    }

    #[tokio::test]
    async fn the_first_read_asks_what_the_project_has_and_the_next_ones_know() {
        let fake = scripted([no_shape(), combined_answer(), combined_answer()]);
        let calls = fake.calls.clone();
        let (reader, shape) = (reader(fake), KnownShape::default());
        for taken in [2, 3] {
            read_group(&reader, &shape, PlatformGroup::Essentials)
                .await
                .expect("overview");
            assert_eq!(calls.lock().unwrap().len(), taken);
        }
        assert_eq!(calls.lock().unwrap()[0], format!("read {SHAPE_SQL}"));
    }

    #[tokio::test]
    async fn a_project_that_changed_is_read_again_with_what_it_has_now() {
        let now = json!({ "statementsLoaded": false, "relations": [{
            "schema": "supabase_migrations", "name": "schema_migrations", "columns": ["version"]
        }]});
        let answer = || combined_answer_from(now.clone());
        let fake = scripted([answer(), answer(), answer()]);
        let calls = fake.calls.clone();
        let (reader, shape) = (reader(fake), known(Shape::default()));
        for taken in [2, 3] {
            read_group(&reader, &shape, PlatformGroup::Essentials)
                .await
                .expect("overview");
            assert_eq!(calls.lock().unwrap().len(), taken);
        }
        let from = "FROM supabase_migrations.schema_migrations";
        let calls = calls.lock().unwrap();
        assert!(!calls[0].contains(from));
        assert!(calls[1].contains(from) && calls[2].contains(from));
    }

    #[tokio::test]
    async fn the_literals_of_a_running_query_do_not_reach_the_overview() {
        let item = |kind: &str| {
            json!({ "kind": kind, "name": "1",
                "details": { "statement": "SELECT * FROM t WHERE email = 'ada@example.com'" } })
        };
        let data = json!({ "metrics": [], "items": [item("longQuery"), item("statement")] });
        let answer = json!({
            "sections": { "performance": data, "api": { "metrics": [], "items": [] } },
            "shape": { "relations": [], "statementsLoaded": false }
        });
        let fake = scripted([Ok(json!([{ "json": answer.to_string() }]))]);
        let known = known(Shape::default());
        let overview = read_group(&reader(fake), &known, PlatformGroup::Details)
            .await
            .expect("overview");
        let items = &overview.sections[0].items;
        assert_eq!(
            items[0].details["statement"],
            "SELECT * FROM t WHERE email = '…'"
        );
        assert!(items[1].details["statement"].contains("ada@example.com"));
    }

    fn both_groups(shape: &Shape) -> Vec<(&'static str, String)> {
        let mut all = sections(PlatformGroup::Essentials, shape);
        all.extend(sections(PlatformGroup::Details, shape));
        all
    }

    #[test]
    fn no_statement_names_a_secret() {
        for shape in [Shape::default(), Shape::full()] {
            let mut statements = both_groups(&shape);
            statements.push(("combined", combined_sql(&statements)));
            statements.extend(super::find::statements(&shape));
            for (id, sql) in statements {
                let sql = sql.to_lowercase();
                // `SELECT *` would take in columns nobody listed here.
                for never in [
                    "encrypted_password",
                    "decrypted",
                    "vault.secrets.",
                    "refresh_tokens",
                    "one_time_tokens",
                    "_token",
                    "token_",
                    "phone_change",
                    "email_change",
                    "friendly_name",
                    "raw_user_meta_data",
                    "identity_data",
                    "command",
                    "jwt",
                    "select *",
                    ".*",
                    "to_json(u",
                    "row_to_json",
                ] {
                    assert!(!sql.contains(never), "{id} has {never}");
                }
                // The word itself: the table of the Vault, a metric's key and a filter use it.
                let secret = sql
                    .replace("vault.secrets", "")
                    .replace("'vault', 'secrets'", "")
                    .replace("'secrets'", "")
                    .replace("'vaultsecret'", "")
                    .replace(SECRET_PATTERN, "");
                assert!(!secret.contains("secret"), "{id} reads a secret");
                assert!(!secret.contains("passw"), "{id} reads a password");
            }
        }
    }

    #[test]
    fn a_part_the_role_cannot_use_is_left_out_of_the_statements() {
        let ids = |shape: &Shape| -> Vec<&str> {
            sections(PlatformGroup::Details, shape)
                .iter()
                .map(|(id, _)| *id)
                .collect()
        };
        let full = Shape::full();
        assert_eq!(
            ids(&full),
            ["performance", "api", "jobs", "vault", "auth", "storage"]
        );
        assert_eq!(ids(&Shape::default()), ["performance", "api"]);
        let bare = full
            .without("cron", "job")
            .without("vault", "secrets")
            .closed("auth", "users")
            .closed("storage", "objects");
        assert_eq!(ids(&bare), ["performance", "api"]);
    }

    #[tokio::test]
    async fn every_section_is_listed_when_none_can_be_read() {
        let sections = read(&reader(FakeSession::default())).await.sections;
        assert_eq!(ids(&sections), ORDER);
        assert!(sections.iter().all(|section| section.error.is_some()));
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn the_combined_statement_answers_as_the_separate_ones_do() {
        let reader = seed_reader("postgres");
        let shape = seed_shape().await;
        for group in [PlatformGroup::Essentials, PlatformGroup::Details] {
            let asked = sections(group, &shape);
            let (seen, together) = combined(&reader, &asked).await.expect("combined");
            assert_eq!(seen, shape);
            let apart = one_by_one(&reader, &asked).await.expect("apart");
            assert_eq!(together.len(), apart.len());
            for (((id, _), together), apart) in asked.iter().zip(together).zip(apart) {
                let (together, apart) = (together.into_parts(), apart.expect(id).into_parts());
                let keys = |metrics: &[PlatformMetric]| -> Vec<String> {
                    metrics.iter().map(|metric| metric.key.clone()).collect()
                };
                assert_eq!(keys(&together.0), keys(&apart.0), "{id}");
                assert_eq!(together.1.len(), apart.1.len(), "{id}");
            }
        }
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn no_seeded_secret_reaches_the_overview() {
        let (reader, shape) = (seed_reader("postgres"), KnownShape::default());
        for group in [PlatformGroup::Essentials, PlatformGroup::Details] {
            let overview = read_group(&reader, &shape, group).await.expect("overview");
            assert!(overview
                .sections
                .iter()
                .all(|section| section.error.is_none()));
            let text = serde_json::to_string(&overview).unwrap();
            assert!(text.contains("mock"), "{text}");
            assert!(!text.contains("never-read"), "{text}");
        }
    }
}
