use super::shape::Shape;
use super::sql::{epoch, iso, when};
use super::Scan;

/// A project can have a bucket for each of its users.
const BUCKETS: usize = 200;

/// The objects are read once, and only while the size of their table is within `scan`.
/// `metadata` is client-supplied, so a size that is not a plain integer counts as 0 instead of
/// failing the cast, and the total is capped to what an i64 holds.
pub(super) fn sql(shape: &Shape, scan: Scan) -> String {
    let range = scan.sql(&["storage.objects"]);
    let bucket = |column: &str| shape.has("storage", "buckets", &[column]);
    let (sizes_known, types_known) = (bucket("file_size_limit"), bucket("allowed_mime_types"));
    let public_buckets = when(
        bucket("public"),
        "(SELECT count(*) FROM storage.buckets WHERE public)",
    );
    let (public, size_limit, mime_types) = (
        when(bucket("public"), "s.public::text"),
        when(sizes_known, "s.file_size_limit::text"),
        when(types_known, "array_to_string(s.allowed_mime_types, ', ')"),
    );
    let (sizes_known, types_known) = (i32::from(sizes_known), i32::from(types_known));
    let restricted = super::sql::restricted(&["storage.buckets", "storage.objects"]);
    let (last_upload, bucket_upload) = (epoch("max(last_upload)"), iso("b.last_upload"));
    format!(
        "\
WITH scan AS MATERIALIZED ({range}), per_bucket AS MATERIALIZED (
  SELECT bucket_id, count(*) AS objects, max(created_at) AS last_upload, sum(
    CASE WHEN metadata->>'size' ~ '^[0-9]{{1,15}}$' THEN (metadata->>'size')::bigint ELSE 0 END
  ) AS bytes
  FROM storage.objects
  WHERE (SELECT allowed FROM scan)
  GROUP BY bucket_id
), totals AS (
  SELECT COALESCE(sum(objects), 0)::bigint AS objects,
    LEAST(COALESCE(sum(bytes), 0), 9223372036854775807)::bigint AS bytes,
    {last_upload} AS last_upload
  FROM per_bucket
  HAVING (SELECT allowed FROM scan)
)
SELECT json_build_object(
  'metrics', json_build_array(
    json_build_object('key', 'buckets', 'value', (SELECT count(*) FROM storage.buckets)),
    json_build_object('key', 'publicBuckets', 'value', {public_buckets}),
    json_build_object('key', 'sizeLimitsKnown', 'value', {sizes_known}),
    json_build_object('key', 'fileTypesKnown', 'value', {types_known}),
    json_build_object('key', 'objects', 'value', (SELECT objects FROM totals)),
    json_build_object('key', 'totalBytes', 'value', (SELECT bytes FROM totals)),
    json_build_object('key', 'lastUploadAt', 'value', (SELECT last_upload FROM totals)),
    json_build_object('key', 'policies', 'value', (SELECT count(*) FROM pg_policies
      WHERE schemaname = 'storage' AND tablename = 'objects')),
    json_build_object('key', 'beyondScan', 'value', beyond::int),
    json_build_object('key', 'objectsEstimate', 'value', CASE WHEN beyond THEN estimate END),
    json_build_object('key', 'restricted', 'value', {restricted})
  ),
  'items', COALESCE((
    SELECT json_agg(json_build_object(
      'kind', 'bucket', 'name', b.name,
      'details', json_build_object(
        'id', b.id,
        'public', b.public,
        'fileSizeLimit', b.file_size_limit,
        'allowedMimeTypes', b.allowed_mime_types,
        'objects', CASE WHEN allowed THEN COALESCE(b.objects, 0)::text END,
        'bytes', CASE WHEN allowed THEN COALESCE(b.bytes, 0)::text END,
        'lastUploadAt', {bucket_upload})
    ) ORDER BY b.bytes DESC NULLS LAST, b.name)
    FROM (
      SELECT s.id, s.name, {public} AS public, {size_limit} AS file_size_limit,
        {mime_types} AS allowed_mime_types,
        p.objects, p.bytes, p.last_upload
      FROM storage.buckets s
      LEFT JOIN per_bucket p ON p.bucket_id = s.id
      ORDER BY p.bytes DESC NULLS LAST, s.name LIMIT {BUCKETS}
    ) b
  ), '[]')
)::text AS json
FROM scan"
    )
}

#[cfg(test)]
mod tests {
    use super::sql;
    use crate::overview::shape::Shape;
    use crate::overview::testing::{after, after_as, items, metric, seed_shape, shape_after};
    use crate::overview::{Scan, QUICK};
    use serde_json::{json, Value};

    /// Counts nothing the seed has, as for a project whose table is larger.
    const TOO_SMALL: Scan = Scan {
        above: -1,
        up_to: 0,
    };

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn an_object_without_a_numeric_size_counts_as_zero_bytes() {
        let data = after(
            "INSERT INTO storage.objects (bucket_id, name, metadata) VALUES \
             ('mock-public', 'bizzi/none', NULL), \
             ('mock-public', 'bizzi/absent', '{}'), \
             ('mock-public', 'bizzi/text', '{\"size\": \"big\"}'), \
             ('mock-public', 'bizzi/huge', '{\"size\": 99999999999999999999}')",
            &sql(&seed_shape().await, QUICK),
        )
        .await;
        assert_eq!(metric(&data, "objects"), 7);
        assert_eq!(metric(&data, "totalBytes"), 600);
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_bucket_with_limits_reports_them() {
        let data = after(
            "UPDATE storage.buckets SET file_size_limit = 1048576, \
             allowed_mime_types = ARRAY['image/png', 'image/jpeg'] WHERE id = 'mock-public'",
            &sql(&seed_shape().await, QUICK),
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

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn buckets_from_before_their_limits_existed_are_still_listed() {
        let older = "ALTER TABLE storage.buckets DROP COLUMN public, DROP COLUMN file_size_limit, \
             DROP COLUMN allowed_mime_types";
        let shape = shape_after("supabase_admin", older).await;
        let data = after_as("supabase_admin", older, &sql(&shape, QUICK)).await;
        assert_eq!(metric(&data, "buckets"), 2);
        assert_eq!(metric(&data, "objects"), 3);
        assert_eq!(
            [
                metric(&data, "sizeLimitsKnown"),
                metric(&data, "fileTypesKnown")
            ],
            [0, 0]
        );
        let now = after("SELECT 1", &sql(&seed_shape().await, QUICK)).await;
        assert_eq!(
            [
                metric(&now, "sizeLimitsKnown"),
                metric(&now, "fileTypesKnown")
            ],
            [1, 1]
        );
    }

    #[test]
    fn storage_objects_are_read_once() {
        assert_eq!(
            sql(&Shape::full(), QUICK)
                .matches("FROM storage.objects")
                .count(),
            1
        );
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn each_bucket_has_its_size_and_last_upload() {
        // Only the tables' owner may add the policy.
        let data = after_as(
            "supabase_admin",
            "UPDATE storage.objects SET created_at = '2026-03-01 10:00+00' WHERE name = 'mock/first.txt'; \
             INSERT INTO storage.buckets (id, name) VALUES ('bizzi-empty', 'bizzi-empty'); \
             CREATE POLICY bizzi_read ON storage.objects FOR SELECT USING (true)",
            &sql(&seed_shape().await, QUICK),
        )
        .await;
        let details: Vec<_> = items(&data, "bucket")
            .iter()
            .map(|item| {
                let details = &item["details"];
                let text = |key: &str| details[key].as_str().map(str::to_string);
                (
                    text("id").unwrap(),
                    text("objects"),
                    text("bytes"),
                    text("lastUploadAt"),
                )
            })
            .collect();
        let text = |value: &str| Some(value.to_string());
        assert_eq!(
            details,
            [
                (
                    "mock-private".to_string(),
                    text("1"),
                    text("300"),
                    text("2026-01-01T00:00:00+00:00")
                ),
                (
                    "mock-public".to_string(),
                    text("2"),
                    text("300"),
                    text("2026-03-01T10:00:00+00:00")
                ),
                ("bizzi-empty".to_string(), text("0"), text("0"), None),
            ]
        );
        assert_eq!(metric(&data, "lastUploadAt"), 1_772_359_200);
        assert_eq!(metric(&data, "policies"), 1);
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_large_table_is_estimated_and_not_counted() {
        let data = after("SELECT 1", &sql(&seed_shape().await, TOO_SMALL)).await;
        assert_eq!(metric(&data, "beyondScan"), 1);
        assert_eq!(metric(&data, "buckets"), 2);
        let value = |key: &str| {
            data["metrics"]
                .as_array()
                .unwrap()
                .iter()
                .find(|metric| metric["key"] == key)
                .unwrap()["value"]
                .clone()
        };
        assert_eq!(
            [value("objects"), value("totalBytes")],
            [Value::Null, Value::Null]
        );
        assert_eq!(items(&data, "bucket")[0]["details"]["objects"], json!(null));
        // A size within the range of neither group is too large for both.
        let small = after(
            "SELECT 1",
            &sql(
                &seed_shape().await,
                Scan {
                    above: 1 << 40,
                    up_to: 1 << 41,
                },
            ),
        )
        .await;
        assert_eq!(metric(&small, "beyondScan"), 0);
        assert_eq!(
            items(&small, "bucket")[0]["details"]["objects"],
            json!(null)
        );
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_role_subject_to_row_security_is_flagged() {
        let limited = after_as(
            "supabase_admin",
            "CREATE ROLE bizzi_rls NOLOGIN; GRANT USAGE ON SCHEMA storage TO bizzi_rls; \
             GRANT SELECT ON storage.buckets, storage.objects TO bizzi_rls; \
             SET LOCAL ROLE bizzi_rls",
            &sql(&seed_shape().await, QUICK),
        )
        .await;
        assert_eq!(metric(&limited, "restricted"), 1);
        assert_eq!(metric(&limited, "objects"), 0);
        assert_eq!(
            metric(
                &after("SELECT 1", &sql(&seed_shape().await, QUICK)).await,
                "restricted"
            ),
            0
        );
    }
}
