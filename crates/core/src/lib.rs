mod adapter;
mod cell;
mod column_keys;
#[cfg(feature = "conformance")]
pub mod conformance;
mod document;
mod engines;
mod foreign_keys;
mod profiles;
mod query_error;
mod risk;
mod sql;
mod types;

pub use adapter::{
    schema_cache_is_fresh, Adapter, AdapterError, ConnectConfig, Session, SshTunnelAuth,
    SshTunnelConfig,
};
pub use cell::integer_json;
pub use column_keys::column_keys;
pub use document::{
    CollectionKind, CollectionSchema, CollectionValidator, DocValue, DocumentAdapter,
    DocumentCommandResult, DocumentExportFormat, DocumentExportRequest, DocumentIndex, DocumentOp,
    DocumentOpResult, DocumentPage, DocumentProblem, DocumentSession, ExtJsonMode, FieldSample,
    FieldSummary, FindRequest, IndexDraft, Namespace, ValidatorKind,
};
pub use engines::{
    dialect_from_label, engine_specs, paradigm_of, validate_params, EngineSpec, Paradigm,
    ParamKind, ParamRule,
};
pub use foreign_keys::column_foreign_keys;
pub use profiles::{
    clamp_pool_size, connect_config_from_profile, database_required, dialect_is_supported,
    dialect_label, history_item_from_result, merge_insert_runs, new_connection_requires_password,
    overlay_schema, password_required, profile_from_save_input, resolve_connection_password,
    resolve_optional_secret, resolve_stored_password, ssh_secret_key, ssh_tunnel_from_profile,
    ssh_tunnel_from_save, validate_folder_name, validate_save_input, validate_ssh_save_input,
    MAX_POOL_SIZE, MIN_POOL_SIZE,
};
pub use query_error::*;
pub use risk::{push_risk, statement_risks, RiskKind, SqlFamily, StatementRisk};
pub use sql::{
    clamp_preview_page, classify_sql, clip_message, clip_result_echo, count_select_sql,
    paged_select_sql, split_sql_ranges, split_sql_statements, PostgresSql, QueryKind, SqlDialect,
    SqlRange, DEFAULT_PREVIEW_LIMIT,
};
pub use types::*;
