use db_core::{AdapterError, PlatformSection};
use db_postgres::ReadFailure;

use super::auth::{live, user_columns, USER_ITEM};
use super::shape::Shape;
use super::{read_as, KnownShape, SectionData};
use crate::reader::CatalogReader;

const LIMIT: usize = 20;
const TOO_SLOW: &str = "No user has exactly this email or phone, and looking for it inside longer ones took too long, so the search was stopped. Type the whole email, phone or ID.";

/// `auth.users` can hold millions of rows. The first two use the indexes Supabase Auth creates;
/// `Part` reads the table until it has enough users.
#[derive(Clone, Copy)]
enum Match {
    Id,
    Whole,
    Part,
}

fn is_uuid(term: &str) -> bool {
    term.len() == 36
        && term.bytes().enumerate().all(|(at, byte)| match at {
            8 | 13 | 18 | 23 => byte == b'-',
            _ => byte.is_ascii_hexdigit(),
        })
}

/// Supabase Auth keeps only the digits. Empty for a term that is no phone number.
fn phone_digits(term: &str) -> String {
    if term
        .chars()
        .all(|char| char.is_ascii_digit() || "+-(). ".contains(char))
    {
        term.chars().filter(char::is_ascii_digit).collect()
    } else {
        String::new()
    }
}

/// `term` and `phone` are SQL expressions: the statement's parameters.
fn sql(shape: &Shape, by: Match, term: &str, phone: &str) -> String {
    let user = |column: &str| shape.has("auth", "users", &[column]);
    let conditions = match by {
        Match::Id => vec![format!("id = {term}::uuid")],
        Match::Whole => {
            // Each names what its index needs: one is on (instance_id, lower(email)), and the other
            // leaves out the users who sign in through SSO.
            let mut whole = Vec::new();
            if user("instance_id") {
                whole.push(format!(
                    "instance_id = '00000000-0000-0000-0000-000000000000' \
                     AND lower(email) = lower({term})"
                ));
            }
            if user("is_sso_user") {
                whole.push(format!("is_sso_user = false AND email = lower({term})"));
            }
            if whole.is_empty() {
                whole.push(format!("lower(email) = lower({term})"));
            }
            if user("phone") {
                whole.push(format!("{phone} <> '' AND phone = {phone}"));
            }
            whole
        }
        Match::Part => {
            let mut part = format!("strpos(lower(email), lower({term})) > 0");
            if user("phone") {
                part = format!("({part} OR ({phone} <> '' AND strpos(phone, {phone}) > 0))");
            }
            vec![part]
        }
    };
    let live = live(shape);
    let found = conditions
        .iter()
        .map(|condition| format!("SELECT id FROM auth.users WHERE {condition} AND {live}"))
        .collect::<Vec<_>>()
        .join(" UNION ");
    let columns = user_columns(shape);
    let one_more = LIMIT + 1;
    format!(
        "\
WITH found AS MATERIALIZED ({found} LIMIT {one_more}), listed AS (
  SELECT {columns} FROM auth.users WHERE id IN (SELECT id FROM found)
  ORDER BY created_at DESC NULLS LAST, id LIMIT {LIMIT}
)
SELECT json_build_object(
  'metrics', json_build_array(
    json_build_object('key', 'more', 'value', (SELECT count(*) FROM found) / {one_more})),
  'items', COALESCE((
    SELECT json_agg({USER_ITEM} ORDER BY created_at DESC NULLS LAST, id) FROM listed), '[]')
)::text AS json"
    )
}

/// The users whose email, phone or id is `term`, or else the ones whose email or phone contains it.
pub(crate) async fn users(
    reader: &CatalogReader,
    known: &KnownShape,
    term: &str,
) -> Result<PlatformSection, AdapterError> {
    let term = term.trim();
    let mut found = SectionData {
        metrics: Vec::new(),
        items: Vec::new(),
    };
    let tries: &[Match] = match term {
        "" => &[],
        id if is_uuid(id) => &[Match::Id],
        _ => &[Match::Whole, Match::Part],
    };
    if !tries.is_empty() {
        let shape = match known.get() {
            Some(shape) => shape,
            None => known.read(reader).await?,
        };
        let phone = phone_digits(term);
        for by in tries {
            let sql = sql(&shape, *by, "$1", "$2");
            found = match read_as(reader, &sql, &[term, &phone]).await {
                Err(ReadFailure::Refused(error))
                    if matches!(by, Match::Part)
                        && error.to_string().contains("statement timeout") =>
                {
                    return Err(AdapterError::msg(TOO_SLOW));
                }
                result => result?,
            };
            if !found.items.is_empty() {
                break;
            }
        }
    }
    let (metrics, items) = found.into_parts();
    Ok(PlatformSection {
        id: "auth".into(),
        error: None,
        metrics,
        items,
    })
}

#[cfg(test)]
pub(super) fn statements(shape: &Shape) -> Vec<(&'static str, String)> {
    [Match::Id, Match::Whole, Match::Part]
        .map(|by| ("find", sql(shape, by, "$1", "$2")))
        .into()
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use serde_json::{json, Value};

    use super::{is_uuid, phone_digits, sql, users, Match, TOO_SLOW};
    use crate::overview::shape::Shape;
    use crate::overview::testing::{after, metric, names, seed_shape};
    use crate::overview::KnownShape;
    use crate::reader::tests::{reader, seed_reader};
    use crate::session::fake::FakeSession;

    const USER: &str = "00000000-0000-4000-8000-000000000001";

    #[test]
    fn a_term_is_read_as_what_it_looks_like() {
        assert!(is_uuid(USER));
        assert!(!is_uuid(&USER[1..]) && !is_uuid(&USER.replace('-', "0")));
        assert_eq!(phone_digits("+1 (555) 000-1"), "15550001");
        for other in ["ana1@example.com", "", "a1"] {
            assert_eq!(phone_digits(other), "");
        }
    }

    fn answer(names: &[&str]) -> Result<Value, String> {
        let items: Vec<_> = names
            .iter()
            .map(|name| json!({ "kind": "user", "name": name, "details": {} }))
            .collect();
        Ok(json!([{ "json": json!({ "metrics": [], "items": items }).to_string() }]))
    }

    async fn search(
        term: &str,
        script: Vec<Result<Value, String>>,
    ) -> (Result<usize, String>, Vec<String>) {
        let fake = FakeSession {
            script: Mutex::new(script.into()),
            ..FakeSession::default()
        };
        let calls = fake.calls.clone();
        let known = KnownShape(Mutex::new(Some(Shape::full())));
        let found = users(&reader(fake), &known, term).await;
        let calls = calls.lock().unwrap().clone();
        (
            found
                .map(|section| section.items.len())
                .map_err(|error| error.to_string()),
            calls,
        )
    }

    #[tokio::test]
    async fn the_table_is_read_only_when_no_index_has_the_answer() {
        let (found, calls) = search("ana@example.com", vec![answer(&["ana"])]).await;
        assert_eq!((found, calls.len()), (Ok(1), 1));
        let (found, calls) = search("ana", vec![answer(&[]), answer(&["ana", "joana"])]).await;
        assert_eq!((found, calls.len()), (Ok(2), 2));
        assert!(!calls[0].contains("strpos") && calls[1].contains("strpos"));
        let (found, calls) = search(USER, vec![answer(&[])]).await;
        assert_eq!((found, calls.len()), (Ok(0), 1));
        let (found, calls) = search("  ", vec![]).await;
        assert_eq!((found, calls.len()), (Ok(0), 0));
    }

    #[tokio::test]
    async fn the_term_is_sent_apart_from_the_statement() {
        let term = "ana'; DROP";
        let (_, calls) = search(term, vec![answer(&[]), answer(&[])]).await;
        assert!(calls.iter().all(|sql| !sql.contains("ana")), "{calls:?}");
    }

    #[tokio::test]
    async fn a_search_that_takes_too_long_says_what_is_fast() {
        let slow = || Err("canceling statement due to statement timeout".to_string());
        let (found, calls) = search("ana", vec![answer(&[]), slow()]).await;
        assert_eq!((found, calls.len()), (Err(TOO_SLOW.into()), 2));
        let (found, calls) = search("ana", vec![slow()]).await;
        assert_eq!(found, slow().map(|_: Value| 0));
        assert_eq!(calls.len(), 1);
    }

    async fn part(term: &str, phone: &str) -> Vec<String> {
        let setup = "INSERT INTO auth.users (id, email, phone, created_at) \
            SELECT gen_random_uuid(), email, phone, now() - age * interval '1 hour' FROM (VALUES \
              ('Bizzi_100%@example.com', NULL, 1), ('bizziX1000@example.com', NULL, 2), \
              (NULL, '15550001', 3), ('o''bizzi\\@example.com', '', 4)) mock (email, phone, age)";
        let sql = sql(&seed_shape().await, Match::Part, term, phone);
        names(&after(setup, &sql).await, "user")
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_part_is_found_as_it_is_written() {
        assert_eq!(part("'BIZZI_1'", "''").await, ["Bizzi_100%@example.com"]);
        assert_eq!(part("'100%'", "''").await, ["Bizzi_100%@example.com"]);
        assert_eq!(part("'i\\@'", "''").await, ["o'bizzi\\@example.com"]);
        assert_eq!(part("'+1 555'", "'1555'").await, ["15550001"]);
        assert!(part("'%'", "''").await.len() == 1 && part("'nobody'", "''").await.is_empty());
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn twenty_users_are_listed_and_the_rest_is_said() {
        let shape = seed_shape().await;
        for (created, listed, more) in [(20, 20, 0), (21, 20, 1)] {
            let setup = format!(
                "INSERT INTO auth.users (id, email, created_at) SELECT gen_random_uuid(), \
                 'bizzi' || n || '@example.com', now() FROM generate_series(1, {created}) n"
            );
            let data = after(&setup, &sql(&shape, Match::Part, "'bizzi'", "''")).await;
            assert_eq!(names(&data, "user").len(), listed);
            assert_eq!(metric(&data, "more"), more);
        }
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_soft_deleted_user_is_not_found() {
        let shape = seed_shape().await;
        let setup = format!("UPDATE auth.users SET deleted_at = now() WHERE id = '{USER}'");
        for (by, term) in [
            (Match::Id, USER),
            (Match::Whole, "mock1@example.com"),
            (Match::Part, "mock1"),
        ] {
            let sql = sql(&shape, by, &format!("'{term}'"), "''");
            assert_eq!(names(&after("SELECT 1", &sql).await, "user").len(), 1);
            assert!(names(&after(&setup, &sql).await, "user").is_empty());
        }
    }

    /// A stand-in for the table of a hosted project, with what the seed leaves out. Altering
    /// `auth.users` itself would lock it for the tests that run beside this one.
    const HOSTED: &str = "\
        CREATE TEMP TABLE users (LIKE auth.users); \
        ALTER TABLE pg_temp.users ADD COLUMN IF NOT EXISTS instance_id uuid, \
          ADD COLUMN IF NOT EXISTS phone text, \
          ADD COLUMN IF NOT EXISTS phone_confirmed_at timestamptz, \
          ADD COLUMN IF NOT EXISTS deleted_at timestamptz, \
          ADD COLUMN IF NOT EXISTS banned_until timestamptz, \
          ADD COLUMN IF NOT EXISTS raw_app_meta_data jsonb, \
          ADD COLUMN IF NOT EXISTS is_anonymous boolean, \
          ADD COLUMN IF NOT EXISTS is_sso_user boolean NOT NULL DEFAULT false; \
        CREATE UNIQUE INDEX users_pkey ON pg_temp.users (id); \
        CREATE UNIQUE INDEX users_email_partial_key ON pg_temp.users (email) WHERE is_sso_user = false; \
        CREATE INDEX users_instance_id_email_idx ON pg_temp.users (instance_id, lower(email::text)); \
        CREATE UNIQUE INDEX users_phone_key ON pg_temp.users (phone); \
        CREATE FUNCTION pg_temp.plan(query text) RETURNS text LANGUAGE plpgsql AS $plan$ \
          DECLARE line text; whole text := ''; \
          BEGIN FOR line IN EXECUTE 'EXPLAIN ' || query LOOP whole := whole || line || chr(10); \
          END LOOP; RETURN whole; END $plan$; \
        SET LOCAL enable_seqscan = off";

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_whole_email_phone_or_id_is_found_through_an_index() {
        let shape = Shape::full();
        for (by, term, indexes) in [
            (Match::Id, USER, &["users_pkey"][..]),
            (
                Match::Whole,
                "15550001",
                &[
                    "users_email_partial_key",
                    "users_instance_id_email_idx",
                    "users_phone_key",
                ],
            ),
        ] {
            let sql = sql(&shape, by, &format!("'{term}'"), &format!("'{term}'"))
                .replace("auth.users", "pg_temp.users");
            let plan = format!("SELECT to_json(pg_temp.plan($query${sql}$query$))::text AS json");
            let plan = after(HOSTED, &plan).await;
            let plan = plan.as_str().expect("a plan");
            assert!(!plan.contains("Seq Scan"), "{plan}");
            for index in indexes {
                assert!(plan.contains(index), "{index}: {plan}");
            }
        }
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_whole_email_is_found_whether_or_not_the_user_signs_in_through_sso() {
        const INSTANCE: &str = "00000000-0000-0000-0000-000000000000";
        let setup = format!(
            "{HOSTED}; INSERT INTO pg_temp.users (id, email, instance_id, is_sso_user, is_anonymous, created_at) \
             SELECT gen_random_uuid(), email, instance::uuid, sso, false, now() FROM (VALUES \
               ('ana@bizzi.test', '{INSTANCE}', false), ('bia@bizzi.test', NULL, false), \
               ('caio@bizzi.test', '{INSTANCE}', true), ('Davi@Bizzi.test', '{INSTANCE}', true), \
               ('ana@bizzi.test.br', '{INSTANCE}', false)) mock (email, instance, sso)"
        );
        for (term, expected) in [
            ("ANA@bizzi.test", "ana@bizzi.test"),
            ("bia@bizzi.test", "bia@bizzi.test"),
            ("caio@bizzi.test", "caio@bizzi.test"),
            ("davi@bizzi.test", "Davi@Bizzi.test"),
        ] {
            let sql = sql(&Shape::full(), Match::Whole, &format!("'{term}'"), "''")
                .replace("auth.users", "pg_temp.users");
            assert_eq!(names(&after(&setup, &sql).await, "user"), [expected]);
        }
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_search_answers_through_the_reader() {
        let (reader, known) = (seed_reader("postgres"), KnownShape::default());
        for (term, expected) in [
            (USER, 1),
            ("MOCK1@example.com", 1),
            ("mock", 2),
            ("'; DROP TABLE auth.users; --", 0),
        ] {
            let found = users(&reader, &known, term).await.expect(term);
            assert_eq!(found.items.len(), expected, "{term}");
        }
    }
}
