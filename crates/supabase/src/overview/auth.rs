use super::shape::Shape;
use super::sql::{iso, restricted, when};
use super::Scan;

const NEWEST: usize = 8;

/// A soft-deleted user keeps the row, with the email replaced.
pub(super) fn live(shape: &Shape) -> &'static str {
    if shape.has("auth", "users", &["deleted_at"]) {
        "deleted_at IS NULL"
    } else {
        "true"
    }
}

fn anonymous(shape: &Shape) -> &'static str {
    if shape.has("auth", "users", &["is_anonymous"]) {
        "is_anonymous"
    } else {
        "false"
    }
}

fn confirmed(shape: &Shape) -> String {
    let phone = shape.has("auth", "users", &["phone_confirmed_at"]);
    let phone = when(phone, "phone_confirmed_at");
    format!("COALESCE(email_confirmed_at, {phone}) IS NOT NULL")
}

/// The columns of `auth.users` that `USER_ITEM` reads.
pub(super) fn user_columns(shape: &Shape) -> String {
    let user = |column: &str| shape.has("auth", "users", &[column]);
    let (anonymous, confirmed) = (anonymous(shape), confirmed(shape));
    let phone = when(user("phone"), "NULLIF(phone, '')");
    let banned_until = when(user("banned_until"), "banned_until");
    let banned_until = iso(&format!(
        "CASE WHEN {banned_until}::timestamptz > now() THEN {banned_until}::timestamptz END"
    ));
    let provider = when(user("raw_app_meta_data"), "raw_app_meta_data->>'provider'");
    let (created, signed_in) = (iso("created_at"), iso("last_sign_in_at"));
    format!(
        "id, NULLIF(email, '') AS email, {phone} AS phone, {anonymous} AS anonymous,
    {confirmed} AS confirmed, email_confirmed_at IS NOT NULL AS email_confirmed, {provider} AS provider, {created} AS created,
    {signed_in} AS signed_in, {banned_until} AS banned_until, created_at"
    )
}

pub(super) const USER_ITEM: &str = "\
json_build_object('kind', 'user', 'name', COALESCE(email, phone, id::text),
      'details', json_build_object(
        'id', id::text, 'email', email, 'phone', phone, 'provider', provider,
        'anonymous', anonymous::text, 'confirmed', confirmed::text,
        'emailConfirmed', email_confirmed::text, 'createdAt', created,
        'lastSignInAt', signed_in, 'bannedUntil', banned_until))";

/// Counting reads all of these tables, so it is done only while their size is within `scan`; the
/// newest users also come from an index, where the project has one.
pub(super) fn sql(shape: &Shape, scan: Scan) -> String {
    let user = |column: &str| shape.has("auth", "users", &[column]);
    let identities = shape.has("auth", "identities", &["user_id", "provider"]);
    let factors = shape.has("auth", "mfa_factors", &["user_id", "status"]);

    let sessions = shape.has("auth", "sessions", &["id"]);

    let mut tables = vec!["auth.users"];
    tables.extend(sessions.then_some("auth.sessions"));
    tables.extend(identities.then_some("auth.identities"));
    tables.extend(factors.then_some("auth.mfa_factors"));
    let range = scan.sql(&tables);
    let restricted = restricted(&tables);

    let live = live(shape);
    let (owner_live, deleted) = if user("deleted_at") {
        (
            "user_id NOT IN (SELECT id FROM auth.users WHERE deleted_at IS NOT NULL)",
            "count(*) FILTER (WHERE deleted_at IS NOT NULL)",
        )
    } else {
        ("true", "NULL::bigint")
    };
    let sessions = when(
        sessions,
        "(SELECT count(*) FROM auth.sessions HAVING (SELECT allowed FROM scan))",
    );

    let (anonymous, confirmed) = (anonymous(shape), confirmed(shape));
    let columns = user_columns(shape);
    let bans_known = user("banned_until");
    let banned = when(user("banned_until"), "banned_until > now()");
    let mfa = format!(
        "(SELECT count(DISTINCT user_id) FROM auth.mfa_factors
          WHERE status = 'verified' AND {owner_live} HAVING (SELECT allowed FROM scan))"
    );
    let mfa = when(factors, &mfa);
    let providers = if identities {
        format!(
            "SELECT json_build_object('kind', 'provider', 'name', provider,
           'details', json_build_object('users', users::text)) AS item, 1 AS part,
           row_number() OVER (ORDER BY users DESC, provider) AS place
         FROM (SELECT provider, count(DISTINCT user_id) AS users FROM auth.identities
               WHERE (SELECT allowed FROM scan) AND {owner_live} GROUP BY provider) by_provider
         UNION ALL"
        )
    } else {
        String::new()
    };
    format!(
        "\
WITH scan AS MATERIALIZED ({range}), counted AS MATERIALIZED (
  SELECT count(*) FILTER (WHERE {live}) AS users,
    count(*) FILTER (WHERE {live} AND email_confirmed_at IS NOT NULL) AS confirmed,
    count(*) FILTER (WHERE {live} AND NOT {anonymous} AND NOT {confirmed}) AS unconfirmed,
    count(*) FILTER (WHERE {live} AND {anonymous}) AS anonymous,
    CASE WHEN {bans_known} THEN count(*) FILTER (WHERE {live} AND {banned}) END AS banned,
    {deleted} AS deleted,
    count(*) FILTER (WHERE {live} AND created_at >= now() - interval '7 days') AS new_7,
    count(*) FILTER (WHERE {live} AND created_at >= now() - interval '30 days') AS new_30,
    count(*) FILTER (WHERE {live} AND last_sign_in_at >= now() - interval '7 days') AS signed_in
  FROM auth.users
  HAVING (SELECT allowed FROM scan)
), newest AS (
  SELECT {columns}
  FROM auth.users
  WHERE created_at IS NOT NULL AND {live} AND (SELECT allowed OR EXISTS (
    SELECT 1 FROM pg_index i
    JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
    WHERE i.indrelid = 'auth.users'::regclass AND a.attname = 'created_at'
      AND i.indisvalid AND i.indpred IS NULL AND i.indoption[0] IN (0, 3)
  ) FROM scan)
  ORDER BY created_at DESC LIMIT {NEWEST}
)
SELECT json_build_object(
  'metrics', json_build_array(
    json_build_object('key', 'users', 'value', (SELECT users FROM counted)),
    json_build_object('key', 'confirmed', 'value', (SELECT confirmed FROM counted)),
    json_build_object('key', 'unconfirmed', 'value', (SELECT unconfirmed FROM counted)),
    json_build_object('key', 'anonymous', 'value', (SELECT anonymous FROM counted)),
    json_build_object('key', 'banned', 'value', (SELECT banned FROM counted)),
    json_build_object('key', 'mfa', 'value', {mfa}),
    json_build_object('key', 'newLast7Days', 'value', (SELECT new_7 FROM counted)),
    json_build_object('key', 'newLast30Days', 'value', (SELECT new_30 FROM counted)),
    json_build_object('key', 'signedInLast7Days', 'value', (SELECT signed_in FROM counted)),
    json_build_object('key', 'sessions', 'value', {sessions}),
    json_build_object('key', 'beyondScan', 'value', beyond::int),
    json_build_object('key', 'usersEstimate', 'value', CASE WHEN beyond THEN estimate END),
    json_build_object('key', 'deleted', 'value', (SELECT deleted FROM counted)),
    json_build_object('key', 'restricted', 'value', {restricted})
  ),
  'items', COALESCE((SELECT json_agg(item ORDER BY part, place) FROM (
    {providers}
    SELECT {USER_ITEM} AS item, 2 AS part,
      row_number() OVER (ORDER BY created_at DESC, id) AS place
    FROM newest
  ) items), '[]')
)::text AS json
FROM scan"
    )
}

#[cfg(test)]
mod tests {
    use super::sql;
    use crate::overview::shape::Shape;
    use crate::overview::testing::{
        after, after_as, items, metric, names, seed_shape, shape_after,
    };
    use crate::overview::{Scan, QUICK};

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn only_sign_ins_from_the_last_seven_days_are_counted() {
        let data = after(
            "UPDATE auth.users SET last_sign_in_at = NULL; \
             UPDATE auth.users SET last_sign_in_at = now() - interval '6 days' \
               WHERE id = (SELECT id FROM auth.users ORDER BY id LIMIT 1); \
             UPDATE auth.users SET last_sign_in_at = now() - interval '8 days' \
               WHERE id = (SELECT id FROM auth.users ORDER BY id OFFSET 1 LIMIT 1)",
            &sql(&seed_shape().await, QUICK),
        )
        .await;
        assert_eq!(metric(&data, "signedInLast7Days"), 1);
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn users_are_counted_by_what_they_need() {
        let data = after(
            "INSERT INTO auth.users (id, email, email_confirmed_at, phone, phone_confirmed_at, \
               banned_until, created_at) \
             SELECT gen_random_uuid(), email, email_at::timestamptz, phone, phone_at::timestamptz, \
               banned::timestamptz, now() - age::interval \
             FROM (VALUES \
               ('waiting@example.com', NULL, NULL, NULL, NULL, '1 day'), \
               ('', NULL, '15550001', '2026-01-01', NULL, '2 days'), \
               ('was-banned@example.com', '2026-01-01', NULL, NULL, '2020-01-01', '20 days'), \
               ('old@example.com', '2026-01-01', NULL, NULL, 'infinity', '40 days') \
             ) AS mock (email, email_at, phone, phone_at, banned, age)",
            &sql(&seed_shape().await, QUICK),
        )
        .await;
        let counted: Vec<_> = [
            "users",
            "confirmed",
            "unconfirmed",
            "anonymous",
            "banned",
            "mfa",
            "newLast7Days",
            "newLast30Days",
        ]
        .iter()
        .map(|key| (*key, metric(&data, key)))
        .collect();
        assert_eq!(
            counted,
            [
                ("users", 7),
                ("confirmed", 4),
                ("unconfirmed", 1),
                ("anonymous", 1),
                ("banned", 2),
                ("mfa", 1),
                ("newLast7Days", 2),
                ("newLast30Days", 3),
            ]
        );
        let users = items(&data, "user");
        assert_eq!(
            names(&data, "user")[..4],
            [
                "waiting@example.com",
                "15550001",
                "was-banned@example.com",
                "old@example.com"
            ]
        );
        assert_eq!(users[0]["details"]["confirmed"], "false");
        assert_eq!(users[0]["details"]["emailConfirmed"], "false");
        assert_eq!(users[1]["details"]["confirmed"], "true");
        assert_eq!(users[1]["details"]["emailConfirmed"], "false");
        assert!(users[2]["details"]["bannedUntil"].is_null());
        assert_eq!(users[3]["details"]["bannedUntil"], "infinity");
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn the_newest_eight_users_are_listed() {
        let data = after(
            "INSERT INTO auth.users (id, email, created_at) \
             SELECT gen_random_uuid(), 'bizzi' || n || '@example.com', now() - n * interval '1 hour' \
             FROM generate_series(1, 9) n",
            &sql(&seed_shape().await, QUICK),
        )
        .await;
        let expected: Vec<_> = (1..=8).map(|n| format!("bizzi{n}@example.com")).collect();
        assert_eq!(names(&data, "user"), expected);
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn an_older_project_counts_what_its_columns_tell() {
        let shape = Shape::default();
        let data = after("SELECT 1", &sql(&shape, QUICK)).await;
        assert_eq!(metric(&data, "users"), 3);
        assert!(names(&data, "provider").is_empty());
        let banned = data["metrics"]
            .as_array()
            .unwrap()
            .iter()
            .find(|metric| metric["key"] == "banned");
        assert!(banned.unwrap()["value"].is_null());
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_large_table_lists_its_newest_users_only_from_an_index() {
        let none = Scan {
            above: -1,
            up_to: 0,
        };
        let shape = seed_shape().await;
        let data = after("ANALYZE auth.users", &sql(&shape, none)).await;
        assert_eq!(metric(&data, "beyondScan"), 1);
        assert!(names(&data, "user").is_empty() && names(&data, "provider").is_empty());
        let data = after_as(
            "supabase_admin",
            "ANALYZE auth.users; CREATE INDEX bizzi_created ON auth.users (created_at DESC)",
            &sql(&shape, none),
        )
        .await;
        assert_eq!(metric(&data, "usersEstimate"), 3);
        assert_eq!(names(&data, "user").len(), 3);
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_role_subject_to_row_security_is_flagged() {
        let sql = sql(&seed_shape().await, QUICK);
        let limited = after_as(
            "supabase_admin",
            "CREATE ROLE bizzi_rls NOLOGIN; GRANT USAGE ON SCHEMA auth TO bizzi_rls; \
             GRANT SELECT ON ALL TABLES IN SCHEMA auth TO bizzi_rls; \
             SET LOCAL ROLE bizzi_rls",
            &sql,
        )
        .await;
        assert_eq!(metric(&limited, "restricted"), 1);
        assert_eq!(metric(&limited, "users"), 0);
        assert_eq!(metric(&after("SELECT 1", &sql).await, "restricted"), 0);
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_role_that_cannot_read_the_sessions_still_sees_the_users() {
        let setup = "CREATE ROLE bizzi_reader NOLOGIN BYPASSRLS; \
             GRANT USAGE ON SCHEMA auth TO bizzi_reader; \
             GRANT SELECT ON auth.users TO bizzi_reader; SET LOCAL ROLE bizzi_reader";
        let shape = shape_after("supabase_admin", setup).await;
        let data = after_as("supabase_admin", setup, &sql(&shape, QUICK)).await;
        assert_eq!(metric(&data, "users"), 3);
        assert_eq!(names(&data, "user").len(), 3);
        assert!(value(&data, "sessions").is_null());
    }

    fn value<'a>(data: &'a serde_json::Value, key: &str) -> &'a serde_json::Value {
        let metrics = data["metrics"].as_array().unwrap();
        &metrics.iter().find(|metric| metric["key"] == key).unwrap()["value"]
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_soft_deleted_user_is_counted_apart_and_not_listed() {
        let setup = "UPDATE auth.users SET deleted_at = now() \
             WHERE id = '00000000-0000-4000-8000-000000000001'";
        let data = after(setup, &sql(&seed_shape().await, QUICK)).await;
        let counted =
            ["users", "deleted", "confirmed", "banned", "mfa"].map(|key| metric(&data, key));
        assert_eq!(counted, [2, 1, 1, 1, 0]);
        assert_eq!(names(&data, "provider"), ["google"]);
        assert!(!names(&data, "user").contains(&"mock1@example.com".to_string()));
        let without = after("SELECT 1", &sql(&Shape::default(), QUICK)).await;
        assert!(value(&without, "deleted").is_null());
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_user_with_two_providers_counts_for_each() {
        let data = after(
            "INSERT INTO auth.identities (id, user_id, provider, provider_id, identity_data) \
             VALUES (gen_random_uuid(), '00000000-0000-4000-8000-000000000001', 'google', 'x', '{}')",
            &sql(&seed_shape().await, QUICK),
        )
        .await;
        let users: Vec<_> = items(&data, "provider")
            .iter()
            .map(|item| {
                (
                    item["name"].as_str().unwrap(),
                    item["details"]["users"].as_str().unwrap(),
                )
            })
            .collect();
        assert_eq!(users, [("google", "2"), ("email", "1")]);
        assert_eq!(metric(&data, "users"), 3);
    }
}
