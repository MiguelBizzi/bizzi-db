/// `direct` marks the tables added by name, the only ones `DROP TABLE` accepts. The view also lists
/// tables published through their schema or partitioned parent, and unless the publication publishes
/// via the partition root it lists a parent added by name only as its partitions.
pub(super) const SQL: &str = "\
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

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::SQL;
    use crate::overview::testing::{after, after_as, metric};

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_publication_for_all_tables_is_reported() {
        // Only a superuser may publish every table.
        let data = after_as(
            "supabase_admin",
            "DROP PUBLICATION supabase_realtime; \
             CREATE PUBLICATION supabase_realtime FOR ALL TABLES",
            SQL,
        )
        .await;
        assert_eq!(metric(&data, "exists"), 1);
        assert_eq!(metric(&data, "allTables"), 1);
    }

    #[tokio::test]
    #[ignore = "requires the Supabase seed (docker compose up -d --wait supabase)"]
    async fn a_missing_publication_publishes_nothing() {
        let data = after("DROP PUBLICATION supabase_realtime", SQL).await;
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
            SQL,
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
            let data = after(&setup, SQL).await;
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
