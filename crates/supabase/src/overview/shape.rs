use serde::Deserialize;

/// What this project and role offer of the objects that not every project has. Naming a missing one
/// fails the whole statement when it is parsed, so the statements are composed from this.
#[derive(Debug, Clone, Default, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Shape {
    relations: Vec<Relation>,
    /// Without its library loaded at server start, reading `pg_stat_statements` is an error.
    statements_loaded: bool,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub(super) struct Relation {
    pub(super) schema: String,
    name: String,
    /// The ones this role can read.
    columns: Vec<String>,
}

impl Relation {
    fn has(&self, columns: &[&str]) -> bool {
        columns
            .iter()
            .all(|column| self.columns.iter().any(|name| name == column))
    }
}

/// Reads the catalog only, which every role can, and never raises a permission error.
/// `pg_stat_statements.max` is defined by the loaded library.
pub(super) const SHAPE_SQL: &str = "\
SELECT json_build_object(
  'statementsLoaded', current_setting('pg_stat_statements.max', true) IS NOT NULL,
  'relations', COALESCE((
    SELECT json_agg(json_build_object(
      'schema', n.nspname, 'name', c.relname,
      'columns', ARRAY(
        SELECT a.attname::text FROM pg_attribute a
        WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
          AND has_schema_privilege(n.oid, 'USAGE')
          AND has_column_privilege(c.oid, a.attnum, 'SELECT')
        ORDER BY a.attnum)
    ) ORDER BY n.nspname, c.relname)
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r', 'p', 'v') AND (
      (n.nspname, c.relname) IN (
        ('auth', 'users'), ('auth', 'sessions'), ('auth', 'identities'), ('auth', 'mfa_factors'),
        ('storage', 'buckets'), ('storage', 'objects'),
        ('supabase_migrations', 'schema_migrations'),
        ('cron', 'job'), ('cron', 'job_run_details'), ('vault', 'secrets'))
      OR c.relname IN ('pg_stat_statements', 'pg_stat_statements_info'))
  ), '[]')
)::text AS json";

impl Shape {
    fn relation(&self, schema: &str, name: &str) -> Option<&Relation> {
        self.relations
            .iter()
            .find(|relation| relation.schema == schema && relation.name == name)
    }

    pub(super) fn exists(&self, schema: &str, name: &str) -> bool {
        self.relation(schema, name).is_some()
    }

    pub(super) fn has(&self, schema: &str, name: &str, columns: &[&str]) -> bool {
        self.relation(schema, name)
            .is_some_and(|relation| relation.has(columns))
    }

    /// The extension's views, wherever it was installed.
    pub(super) fn statements(&self, view: &str, columns: &[&str]) -> Option<&Relation> {
        self.relations
            .iter()
            .filter(|_| self.statements_loaded)
            .find(|relation| relation.name == view && relation.has(columns))
    }
}

#[cfg(test)]
impl Shape {
    /// Everything the overview can use, with `pg_stat_statements` in a schema that needs quoting.
    pub(crate) fn full() -> Self {
        let relation = |schema: &str, name: &str, columns: &[&str]| Relation {
            schema: schema.into(),
            name: name.into(),
            columns: columns.iter().map(ToString::to_string).collect(),
        };
        Self {
            statements_loaded: true,
            relations: vec![
                relation(
                    "auth",
                    "users",
                    &[
                        "id",
                        "is_anonymous",
                        "phone",
                        "phone_confirmed_at",
                        "banned_until",
                        "raw_app_meta_data",
                        "deleted_at",
                        "instance_id",
                        "is_sso_user",
                    ],
                ),
                relation("auth", "sessions", &["id"]),
                relation("auth", "identities", &["user_id", "provider"]),
                relation("auth", "mfa_factors", &["user_id", "status"]),
                relation(
                    "storage",
                    "buckets",
                    &["public", "file_size_limit", "allowed_mime_types"],
                ),
                relation(
                    "storage",
                    "objects",
                    &["bucket_id", "metadata", "created_at"],
                ),
                relation(
                    "supabase_migrations",
                    "schema_migrations",
                    &["version", "name"],
                ),
                relation(
                    "cron",
                    "job",
                    &[
                        "jobid", "schedule", "active", "database", "username", "jobname",
                    ],
                ),
                relation(
                    "cron",
                    "job_run_details",
                    &["jobid", "runid", "status", "return_message", "start_time"],
                ),
                relation("vault", "secrets", &["name"]),
                relation(
                    "my \"ext\"",
                    "pg_stat_statements",
                    &[
                        "dbid",
                        "queryid",
                        "query",
                        "calls",
                        "rows",
                        "total_exec_time",
                    ],
                ),
                relation("my \"ext\"", "pg_stat_statements_info", &["stats_reset"]),
            ],
        }
    }

    pub(super) fn without(mut self, schema: &str, name: &str) -> Self {
        self.relations
            .retain(|relation| !(relation.schema == schema && relation.name == name));
        self
    }

    /// The relation exists, but the role can read none of it.
    pub(super) fn closed(mut self, schema: &str, name: &str) -> Self {
        for relation in &mut self.relations {
            if relation.schema == schema && relation.name == name {
                relation.columns.clear();
            }
        }
        self
    }
}
