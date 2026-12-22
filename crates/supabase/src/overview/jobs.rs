use super::shape::Shape;
use super::sql::{iso, restricted, safe_text, when};
use super::UNREADABLE_SQL;

/// The run history is never purged and has an index on `runid` only, so the last run of a job is
/// looked for among the newest ones.
const RECENT_RUNS: usize = 5000;
const LISTED: usize = 200;

/// `None` without `pg_cron`. A job's command is not read: it often carries an API key.
pub(super) fn sql(shape: &Shape) -> Option<String> {
    if !shape.exists("cron", "job") {
        return None;
    }
    if !shape.has(
        "cron",
        "job",
        &["jobid", "schedule", "active", "database", "username"],
    ) {
        return Some(UNREADABLE_SQL.into());
    }
    let runs = shape.has(
        "cron",
        "job_run_details",
        &["jobid", "runid", "status", "return_message", "start_time"],
    );
    let mut tables = vec!["cron.job"];
    tables.extend(runs.then_some("cron.job_run_details"));
    let restricted = restricted(&tables);
    let recent = if runs {
        format!(
            "SELECT jobid, runid, status, return_message, start_time FROM cron.job_run_details
  ORDER BY runid DESC LIMIT {RECENT_RUNS}"
        )
    } else {
        "SELECT NULL::bigint AS jobid, NULL::bigint AS runid, NULL::text AS status,
    NULL::text AS return_message, NULL::timestamptz AS start_time WHERE false"
            .into()
    };
    let known = i32::from(runs);
    let name = when(shape.has("cron", "job", &["jobname"]), "j.jobname");
    let started = iso("l.start_time");
    let message = safe_text("l.return_message", 500);
    Some(format!(
        "\
WITH recent AS MATERIALIZED (
  {recent}
), last AS (
  SELECT DISTINCT ON (jobid) jobid, status, return_message, start_time
  FROM recent ORDER BY jobid, runid DESC
)
SELECT json_build_object(
  'metrics', json_build_array(
    json_build_object('key', 'jobs', 'value', (SELECT count(*) FROM cron.job)),
    json_build_object('key', 'active', 'value', (SELECT count(*) FROM cron.job WHERE active)),
    json_build_object('key', 'runsKnown', 'value', {known}),
    json_build_object('key', 'olderRuns', 'value',
      (SELECT (count(*) = {RECENT_RUNS})::int FROM recent)),
    json_build_object('key', 'restricted', 'value', {restricted})
  ),
  'items', COALESCE((SELECT json_agg(item ORDER BY place) FROM (
    SELECT json_build_object('kind', 'job', 'name', COALESCE({name}, ''),
      'details', json_build_object('id', j.jobid::text, 'schedule', j.schedule,
        'active', j.active::text, 'database', j.database, 'username', j.username,
        'lastRunAt', {started}, 'lastStatus', l.status,
        'lastMessage', CASE WHEN l.status = 'failed' THEN {message} END)) AS item,
      row_number() OVER (ORDER BY l.status IS DISTINCT FROM 'failed', j.jobid) AS place
    FROM cron.job j
    LEFT JOIN last l ON l.jobid = j.jobid
    ORDER BY place LIMIT {LISTED}
  ) items), '[]')
)::text AS json"
    ))
}

#[cfg(test)]
mod tests {
    use super::sql;
    use crate::overview::shape::Shape;
    use crate::overview::testing::{after, after_as, items, metric, seed_shape};
    use serde_json::Value;

    #[test]
    fn a_project_without_pg_cron_has_no_section() {
        assert_eq!(sql(&Shape::default()), None);
    }

    async fn statement() -> String {
        sql(&seed_shape().await).expect("a statement")
    }

    fn runs(data: &Value) -> Vec<[Option<String>; 3]> {
        items(data, "job")
            .iter()
            .map(|item| {
                ["id", "lastStatus", "lastMessage"]
                    .map(|key| item["details"][key].as_str().map(str::to_string))
            })
            .collect()
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn each_job_has_its_last_run_and_failed_ones_come_first() {
        let data = after("SELECT 1", &statement().await).await;
        assert_eq!(metric(&data, "jobs"), 3);
        assert_eq!(metric(&data, "active"), 2);
        assert_eq!(metric(&data, "olderRuns"), 0);
        let text = |value: &str| Some(value.to_string());
        assert_eq!(
            runs(&data),
            [
                [
                    text("2"),
                    text("failed"),
                    text("ERROR:  relation \"orders\" does not exist")
                ],
                [text("1"), text("succeeded"), None],
                [text("3"), None, None],
            ]
        );
        let first = items(&data, "job")[0];
        assert_eq!(first["name"], "sync-orders");
        assert_eq!(first["details"]["schedule"], "*/5 * * * *");
        assert_eq!(first["details"]["lastRunAt"], "2026-01-02T03:00:00+00:00");
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_message_that_may_hold_a_key_is_not_shown() {
        let data = after_as(
            "supabase_admin",
            "UPDATE cron.job_run_details SET return_message = \
               'ERROR: bad header ''Authorization: Bearer abc'' was refused' WHERE runid = 3",
            &statement().await,
        )
        .await;
        assert_eq!(runs(&data)[0][2], None);
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn only_the_newest_runs_are_searched() {
        let data = after_as(
            "supabase_admin",
            "INSERT INTO cron.job_run_details (jobid, runid, status) \
             SELECT 2, n, 'succeeded' FROM generate_series(4, 5003) n",
            &statement().await,
        )
        .await;
        assert_eq!(metric(&data, "olderRuns"), 1);
        assert_eq!(runs(&data)[0], [Some("1".to_string()), None, None]);
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_role_that_sees_only_its_own_jobs_is_flagged() {
        let data = after_as(
            "supabase_admin",
            "GRANT USAGE ON SCHEMA cron TO limited; \
             GRANT SELECT ON ALL TABLES IN SCHEMA cron TO limited; SET LOCAL ROLE limited",
            &statement().await,
        )
        .await;
        assert_eq!(metric(&data, "restricted"), 1);
        assert_eq!(metric(&data, "jobs"), 0);
    }
}
