mod crash_log;
mod documents;
mod first_show;
mod fonts;
mod import;
mod platform;
mod ssh_tunnel;
mod update_channel;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use db_core::{
    clip_message, clip_result_echo, connect_config_from_profile, dialect_label,
    history_item_from_result, merge_insert_runs, new_connection_requires_password, overlay_schema,
    paradigm_of, profile_from_save_input, resolve_connection_password, resolve_stored_password,
    schema_cache_is_fresh, ssh_secret_key, ssh_tunnel_from_profile, ssh_tunnel_from_save,
    validate_folder_name, validate_save_input, ActivityLogItem, Adapter, AppSettings,
    ConnectionFolder, ConnectionProfile, ConnectionStatus, DatabaseDialect, DatabaseSchema,
    DocumentAdapter, DocumentSession, ExecuteQueryRequest, Paradigm, PlatformGroup,
    PlatformOverview, PlatformSection, PostgresSql, QueryExecuteResponse, QueryExecutionResult,
    QueryPageRequest, RoutineSource, RoutineSourceRequest, SaveConnectionInput, SaveFolderInput,
    SavedQuery, SchemaSyncRequest, SchemaSyncResponse, Session, SqlDialect, SqlRange,
    SshAuthMethod, SshHostKeyQuestion, SshTunnelConfig, StatementRisk, TablePreviewRequest,
    TestConnectionResult, WorkspaceState,
};
use db_mongo::MongoAdapter;
use db_mssql::MssqlAdapter;
use db_mssql::TSqlSql;
use db_mysql::MySqlSql;
use db_mysql::MysqlAdapter;
use db_postgres::PostgresAdapter;
use db_storage::{
    keychain_unavailable_message, DualSecretStore, FileSecrets, KeychainSecrets, SecretStore,
    Storage, StorageError,
};
use db_supabase::SupabaseAdapter;
use documents::{
    collection_create, collection_drop, collection_index_create, collection_index_drop,
    collection_set_validator, document_filter_text, document_statement_ranges,
    document_value_parse, documents_apply, documents_check, documents_delete, documents_export,
    documents_find, documents_insert, documents_replace, documents_run, documents_sample_fields,
};
use fonts::system_fonts_list;
use import::{import_parse, import_pick_file, import_release, import_rows, ImportStore};
use ssh_tunnel::{HostKey, HostKeys, OpenError, SshTunnel};
use tauri::{AppHandle, Manager, State};
use uuid::Uuid;

type AppSecrets = DualSecretStore<KeychainSecrets, FileSecrets>;

pub struct AppState {
    storage: Mutex<Storage>,
    secrets: AppSecrets,
    sessions: tokio::sync::Mutex<HashMap<String, LiveSession>>,
    tunnels: tokio::sync::Mutex<HashMap<String, SshTunnel>>,
    attempts: ConnectAttempts,
    offered_host_keys: OfferedHostKeys,
}

/// The keys servers showed that the user has not answered for yet. The webview can only accept one
/// of these, never a key of its own.
#[derive(Default)]
struct OfferedHostKeys(Mutex<HashMap<(String, u16), HostKey>>);

impl OfferedHostKeys {
    fn remember(&self, host: &str, port: u16, key: HostKey) -> Result<(), String> {
        self.0
            .lock()
            .map_err(map_err)?
            .insert((host.to_string(), port), key);
        Ok(())
    }

    /// Fails when the server has shown a different key since the user read this fingerprint.
    fn accept(&self, host: &str, port: u16, fingerprint: &str) -> Result<HostKey, String> {
        let mut offered = self.0.lock().map_err(map_err)?;
        match offered.remove(&(host.to_string(), port)) {
            Some(key) if key.info().fingerprint == fingerprint => Ok(key),
            _ => Err("The SSH server's key changed again. Connect to check it.".into()),
        }
    }
}

/// Reaches the webview as a plain message, or as `{ sshHostKey }` when the user has to answer first.
#[derive(Debug, serde::Serialize)]
#[serde(untagged)]
enum ConnectError {
    Message(String),
    #[serde(rename_all = "camelCase")]
    HostKey {
        ssh_host_key: Box<SshHostKeyQuestion>,
    },
}

impl From<String> for ConnectError {
    fn from(message: String) -> Self {
        Self::Message(message)
    }
}

/// Numbers the connects and disconnects of each connection, so that a slow connect that ends after
/// a newer one, or after a disconnect, does not put its session in place.
#[derive(Default)]
struct ConnectAttempts(Mutex<HashMap<String, u64>>);

impl ConnectAttempts {
    fn begin(&self, id: &str) -> Result<u64, String> {
        let mut latest = self.0.lock().map_err(map_err)?;
        let number = latest.entry(id.to_string()).or_default();
        *number += 1;
        Ok(*number)
    }

    fn is_latest(&self, id: &str, number: u64) -> Result<bool, String> {
        Ok(self.0.lock().map_err(map_err)?.get(id) == Some(&number))
    }
}

fn map_err(err: impl std::fmt::Display) -> String {
    err.to_string()
}

static POSTGRES_ADAPTER: PostgresAdapter = PostgresAdapter;
static MYSQL_ADAPTER: MysqlAdapter = MysqlAdapter;
static MSSQL_ADAPTER: MssqlAdapter = MssqlAdapter;
static MONGO_ADAPTER: MongoAdapter = MongoAdapter;
static SUPABASE_ADAPTER: SupabaseAdapter = SupabaseAdapter;
static POSTGRES_SQL: PostgresSql = PostgresSql;
static MYSQL_SQL: MySqlSql = MySqlSql;
static TSQL_SQL: TSqlSql = TSqlSql;

enum EngineKind {
    Relational {
        adapter: &'static dyn Adapter,
        sql: &'static dyn SqlDialect,
    },
    Document {
        adapter: &'static dyn DocumentAdapter,
    },
}

struct RegisteredEngine {
    dialect: DatabaseDialect,
    kind: EngineKind,
}

#[derive(Clone)]
enum LiveSession {
    Relational(Arc<dyn Session>),
    Document(Arc<dyn DocumentSession>),
}

impl LiveSession {
    async fn introspect(&self) -> Result<DatabaseSchema, db_core::AdapterError> {
        match self {
            Self::Relational(session) => session.introspect().await,
            Self::Document(session) => session.introspect().await,
        }
    }

    async fn schema_fingerprint(&self) -> Result<String, db_core::AdapterError> {
        match self {
            Self::Relational(session) => session.schema_fingerprint().await,
            Self::Document(session) => session.schema_fingerprint().await,
        }
    }
}

fn relational(live: LiveSession) -> Result<Arc<dyn Session>, String> {
    match live {
        LiveSession::Relational(session) => Ok(session),
        LiveSession::Document(_) => Err(
            "This connection is a document database; SQL commands are not available".to_string(),
        ),
    }
}

fn document(live: LiveSession) -> Result<Arc<dyn DocumentSession>, String> {
    match live {
        LiveSession::Document(session) => Ok(session),
        LiveSession::Relational(_) => Err(
            "This connection is a SQL database; document commands are not available".to_string(),
        ),
    }
}

/// Every supported engine is registered here. `adapter_for`, `sql_dialect_for` and
/// `document_adapter_for` all read this list, so an engine cannot connect with another
/// engine's splitter.
static REGISTERED_ENGINES: &[RegisteredEngine] = &[
    RegisteredEngine {
        dialect: DatabaseDialect::PostgreSQL,
        kind: EngineKind::Relational {
            adapter: &POSTGRES_ADAPTER,
            sql: &POSTGRES_SQL,
        },
    },
    RegisteredEngine {
        dialect: DatabaseDialect::MySQL,
        kind: EngineKind::Relational {
            adapter: &MYSQL_ADAPTER,
            sql: &MYSQL_SQL,
        },
    },
    RegisteredEngine {
        dialect: DatabaseDialect::SQLServer,
        kind: EngineKind::Relational {
            adapter: &MSSQL_ADAPTER,
            sql: &TSQL_SQL,
        },
    },
    RegisteredEngine {
        dialect: DatabaseDialect::MongoDB,
        kind: EngineKind::Document {
            adapter: &MONGO_ADAPTER,
        },
    },
    RegisteredEngine {
        dialect: DatabaseDialect::Supabase,
        kind: EngineKind::Relational {
            adapter: &SUPABASE_ADAPTER,
            sql: &POSTGRES_SQL,
        },
    },
];

fn registered_engines() -> &'static [RegisteredEngine] {
    REGISTERED_ENGINES
}

fn engine_for(dialect: DatabaseDialect) -> Result<&'static EngineKind, String> {
    registered_engines()
        .iter()
        .find(|engine| engine.dialect == dialect)
        .map(|engine| &engine.kind)
        .ok_or_else(|| format!("{} is not supported", dialect_label(dialect)))
}

fn not_sql(dialect: DatabaseDialect) -> String {
    format!(
        "{} is a document database; SQL is not available on this connection",
        dialect_label(dialect)
    )
}

fn adapter_for(dialect: DatabaseDialect) -> Result<&'static dyn Adapter, String> {
    match engine_for(dialect)? {
        EngineKind::Relational { adapter, .. } => Ok(*adapter),
        EngineKind::Document { .. } => Err(not_sql(dialect)),
    }
}

fn sql_dialect_for(dialect: DatabaseDialect) -> Result<&'static dyn SqlDialect, String> {
    match engine_for(dialect)? {
        EngineKind::Relational { sql, .. } => Ok(*sql),
        EngineKind::Document { .. } => Err(not_sql(dialect)),
    }
}

fn document_adapter_for(dialect: DatabaseDialect) -> Result<&'static dyn DocumentAdapter, String> {
    match engine_for(dialect)? {
        EngineKind::Document { adapter } => Ok(*adapter),
        EngineKind::Relational { .. } => Err(format!(
            "{} is a SQL database; document commands are not available",
            dialect_label(dialect)
        )),
    }
}

fn keychain_enabled(state: &AppState) -> Result<bool, String> {
    Ok(state
        .storage
        .lock()
        .map_err(map_err)?
        .load_app_settings()
        .map_err(map_err)?
        .keychain_enabled)
}

fn secret_keys_for(connection_id: &str) -> [String; 2] {
    [connection_id.to_string(), ssh_secret_key(connection_id)]
}

fn delete_connection_secrets(state: &AppState, connection_id: &str) -> Result<(), String> {
    let enabled = keychain_enabled(state)?;
    delete_secrets(&state.secrets, connection_id, enabled)
}

fn delete_secrets<K: SecretStore, L: SecretStore>(
    secrets: &DualSecretStore<K, L>,
    connection_id: &str,
    keychain_enabled: bool,
) -> Result<(), String> {
    for key in secret_keys_for(connection_id) {
        secrets.delete(keychain_enabled, &key).map_err(map_err)?;
    }
    Ok(())
}

fn store_connection_secrets(
    state: &AppState,
    profile_id: &str,
    input: &SaveConnectionInput,
    keychain_enabled: bool,
) -> Result<(), String> {
    store_secrets(&state.secrets, profile_id, input, keychain_enabled)
}

fn store_secrets<K: SecretStore, L: SecretStore>(
    secrets: &DualSecretStore<K, L>,
    profile_id: &str,
    input: &SaveConnectionInput,
    keychain_enabled: bool,
) -> Result<(), String> {
    if !input.password.is_empty() {
        secrets
            .set(keychain_enabled, profile_id, &input.password)
            .map_err(map_err)?;
    }
    let ssh_secret = match input.ssh_auth {
        SshAuthMethod::Password => input.ssh_password.as_str(),
        SshAuthMethod::PrivateKey => input.ssh_passphrase.as_str(),
    };
    if !ssh_secret.is_empty() {
        secrets
            .set(keychain_enabled, &ssh_secret_key(profile_id), ssh_secret)
            .map_err(map_err)?;
    }
    Ok(())
}

fn profile_from_input(input: SaveConnectionInput) -> ConnectionProfile {
    let id = input
        .id
        .clone()
        .unwrap_or_else(|| format!("conn_{}", Uuid::new_v4()));
    profile_from_save_input(input, id)
}

async fn drop_session(state: &AppState, id: &str) {
    let mut sessions = state.sessions.lock().await;
    // Fails only on a poisoned lock, which also stops the connect it would have outdated.
    let _ = state.attempts.begin(id);
    sessions.remove(id);
    state.tunnels.lock().await.remove(id);
}

#[tauri::command]
async fn connections_list(state: State<'_, AppState>) -> Result<Vec<ConnectionProfile>, String> {
    let mut list = {
        let storage = state.storage.lock().map_err(map_err)?;
        storage.list_connections().map_err(map_err)?
    };
    let sessions = state.sessions.lock().await;
    for item in &mut list {
        item.status = if sessions.contains_key(&item.id) {
            ConnectionStatus::Connected
        } else {
            ConnectionStatus::Disconnected
        };
    }
    Ok(list)
}

#[tauri::command]
fn connections_save(
    state: State<'_, AppState>,
    input: SaveConnectionInput,
) -> Result<ConnectionProfile, String> {
    if new_connection_requires_password(&input) {
        return Err("Password is required".into());
    }
    let keychain_enabled = keychain_enabled(&state)?;
    validate_save_input(&input, keychain_enabled)?;
    let mut profile = profile_from_input(input.clone());
    store_connection_secrets(&state, &profile.id, &input, keychain_enabled)?;
    state
        .storage
        .lock()
        .map_err(map_err)?
        .upsert_connection(&profile)
        .map_err(map_err)?;
    profile.status = ConnectionStatus::Disconnected;
    Ok(profile)
}

#[tauri::command]
fn folders_list(state: State<'_, AppState>) -> Result<Vec<ConnectionFolder>, String> {
    state
        .storage
        .lock()
        .map_err(map_err)?
        .list_folders()
        .map_err(map_err)
}

#[tauri::command]
fn folders_save(
    state: State<'_, AppState>,
    input: SaveFolderInput,
) -> Result<ConnectionFolder, String> {
    let name = validate_folder_name(&input.name)?;
    let folder = ConnectionFolder {
        id: input
            .id
            .unwrap_or_else(|| format!("folder_{}", Uuid::new_v4())),
        name,
    };
    state
        .storage
        .lock()
        .map_err(map_err)?
        .upsert_folder(&folder)
        .map_err(map_err)?;
    Ok(folder)
}

#[tauri::command]
async fn folders_delete(
    state: State<'_, AppState>,
    id: String,
    delete_connections: bool,
) -> Result<(), String> {
    let member_ids = {
        let storage = state.storage.lock().map_err(map_err)?;
        storage
            .list_connection_ids_in_folder(&id)
            .map_err(map_err)?
    };
    if delete_connections {
        for connection_id in &member_ids {
            drop_session(&state, connection_id).await;
            delete_connection_secrets(&state, connection_id)?;
        }
    }
    state
        .storage
        .lock()
        .map_err(map_err)?
        .delete_folder(&id, delete_connections)
        .map_err(map_err)?;
    Ok(())
}

#[tauri::command]
fn connections_move(
    state: State<'_, AppState>,
    id: String,
    folder_id: Option<String>,
    before_id: Option<String>,
) -> Result<(), String> {
    state
        .storage
        .lock()
        .map_err(map_err)?
        .place_connection(&id, folder_id.as_deref(), before_id.as_deref())
        .map_err(map_err)
}

#[tauri::command]
async fn connections_delete(state: State<'_, AppState>, id: String) -> Result<(), String> {
    drop_session(&state, &id).await;
    delete_connection_secrets(&state, &id)?;
    state
        .storage
        .lock()
        .map_err(map_err)?
        .delete_connection(&id)
        .map_err(map_err)
}

async fn open_tunnel(
    app: &AppHandle,
    state: &AppState,
    ssh: Option<SshTunnelConfig>,
    dest_host: &str,
    dest_port: u16,
) -> Result<Option<SshTunnel>, ConnectError> {
    let Some(ssh) = ssh else { return Ok(None) };
    let saved = state
        .storage
        .lock()
        .map_err(map_err)?
        .ssh_host_key(&ssh.host, ssh.port)
        .map_err(map_err)?;
    let host_keys = HostKeys {
        saved: saved.as_deref().and_then(HostKey::parse),
        known_hosts: app
            .path()
            .home_dir()
            .ok()
            .map(|home| home.join(".ssh").join("known_hosts")),
    };
    match SshTunnel::open(&ssh, host_keys, dest_host, dest_port).await {
        Ok(tunnel) => Ok(Some(tunnel)),
        Err(OpenError::Failed(message)) => Err(message.into()),
        Err(OpenError::HostKey { question, offered }) => {
            state
                .offered_host_keys
                .remember(&question.host, question.port, offered)?;
            Err(ConnectError::HostKey {
                ssh_host_key: question,
            })
        }
    }
}

#[tauri::command]
async fn ssh_host_key_trust(
    state: State<'_, AppState>,
    host: String,
    port: u16,
    fingerprint: String,
) -> Result<(), String> {
    let key = state.offered_host_keys.accept(&host, port, &fingerprint)?;
    state
        .storage
        .lock()
        .map_err(map_err)?
        .save_ssh_host_key(&host, port, &key.to_string())
        .map_err(map_err)
}

#[tauri::command]
async fn connections_test(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SaveConnectionInput,
) -> Result<TestConnectionResult, ConnectError> {
    let keychain_enabled = keychain_enabled(&state)?;
    validate_save_input(&input, keychain_enabled)?;
    let stored = match &input.id {
        Some(id) => state.secrets.get(keychain_enabled, id).map_err(map_err)?,
        None => None,
    };
    let password = resolve_connection_password(&input, stored)?;
    let stored_ssh = match &input.id {
        Some(id) => state
            .secrets
            .get(keychain_enabled, &ssh_secret_key(id))
            .map_err(map_err)?,
        None => None,
    };
    let tunnel_cfg = ssh_tunnel_from_save(&input, stored_ssh)?;
    let _tunnel = open_tunnel(&app, &state, tunnel_cfg, &input.host, input.port).await?;
    let profile = profile_from_input(input);
    let cfg = connect_config_from_profile(
        &profile,
        password,
        _tunnel.as_ref().map(SshTunnel::local_port),
    );
    let probe = match paradigm_of(profile.dialect) {
        Paradigm::Relational => adapter_for(profile.dialect)?.test_connection(&cfg).await,
        Paradigm::Document => {
            document_adapter_for(profile.dialect)?
                .test_connection(&cfg)
                .await
        }
    };
    match probe {
        Ok((latency_ms, version)) => Ok(TestConnectionResult {
            ok: true,
            latency_ms,
            message: format!("Connected ({version})"),
        }),
        Err(err) => Ok(TestConnectionResult {
            ok: false,
            latency_ms: 0,
            message: err.to_string(),
        }),
    }
}

#[tauri::command]
async fn connections_connect(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<ConnectionProfile, ConnectError> {
    let attempt = state.attempts.begin(&id)?;
    let mut profile = state
        .storage
        .lock()
        .map_err(map_err)?
        .get_connection(&id)
        .map_err(map_err)?
        .ok_or_else(|| "Connection not found".to_string())?;
    let stored = state
        .secrets
        .get(keychain_enabled(&state)?, &id)
        .map_err(map_err)?;
    let password = resolve_stored_password(profile.dialect, &profile.user, stored)?;
    let ssh_secret = state
        .secrets
        .get(keychain_enabled(&state)?, &ssh_secret_key(&id))
        .map_err(map_err)?;
    let tunnel_cfg = ssh_tunnel_from_profile(&profile, ssh_secret)?;
    let tunnel = open_tunnel(&app, &state, tunnel_cfg, &profile.host, profile.port).await?;
    let cfg = connect_config_from_profile(
        &profile,
        password,
        tunnel.as_ref().map(SshTunnel::local_port),
    );
    let session = match paradigm_of(profile.dialect) {
        Paradigm::Relational => LiveSession::Relational(Arc::from(
            adapter_for(profile.dialect)?
                .connect(&cfg)
                .await
                .map_err(map_err)?,
        )),
        Paradigm::Document => LiveSession::Document(Arc::from(
            document_adapter_for(profile.dialect)?
                .connect(&cfg)
                .await
                .map_err(map_err)?,
        )),
    };
    let mut sessions = state.sessions.lock().await;
    if !state.attempts.is_latest(&id, attempt)? {
        return Err("Not connected".to_string().into());
    }
    sessions.insert(id.clone(), session);
    if let Some(tunnel) = tunnel {
        state.tunnels.lock().await.insert(id, tunnel);
    }
    profile.status = ConnectionStatus::Connected;
    Ok(profile)
}

#[tauri::command]
async fn connections_disconnect(state: State<'_, AppState>, id: String) -> Result<(), String> {
    drop_session(&state, &id).await;
    Ok(())
}

async fn live_session_for(state: &AppState, id: &str) -> Result<LiveSession, String> {
    state
        .sessions
        .lock()
        .await
        .get(id)
        .cloned()
        .ok_or_else(|| "Not connected".to_string())
}

async fn session_for(state: &AppState, id: &str) -> Result<Arc<dyn Session>, String> {
    relational(live_session_for(state, id).await?)
}

async fn document_session_for(
    state: &AppState,
    id: &str,
) -> Result<Arc<dyn DocumentSession>, String> {
    document(live_session_for(state, id).await?)
}

#[tauri::command]
async fn schema_introspect(
    state: State<'_, AppState>,
    connection_id: String,
) -> Result<DatabaseSchema, String> {
    let profile = state
        .storage
        .lock()
        .map_err(map_err)?
        .get_connection(&connection_id)
        .map_err(map_err)?
        .ok_or_else(|| "Connection not found".to_string())?;
    let session = live_session_for(&state, &connection_id).await?;
    let schema = session.introspect().await.map_err(map_err)?;
    Ok(overlay_schema(schema, &profile))
}

#[tauri::command]
async fn schema_routine_source(
    state: State<'_, AppState>,
    input: RoutineSourceRequest,
) -> Result<RoutineSource, String> {
    let session = session_for(&state, &input.connection_id).await?;
    session
        .routine_source(&input.schema, &input.oid)
        .await
        .map_err(map_err)
}

#[tauri::command]
async fn platform_overview(
    state: State<'_, AppState>,
    connection_id: String,
    group: PlatformGroup,
) -> Result<PlatformOverview, String> {
    let session = session_for(&state, &connection_id).await?;
    session.platform_overview(group).await.map_err(map_err)
}

#[tauri::command]
async fn platform_users(
    state: State<'_, AppState>,
    connection_id: String,
    term: String,
) -> Result<PlatformSection, String> {
    let session = session_for(&state, &connection_id).await?;
    session.platform_users(&term).await.map_err(map_err)
}

#[tauri::command]
async fn schema_sync(
    state: State<'_, AppState>,
    input: SchemaSyncRequest,
) -> Result<SchemaSyncResponse, String> {
    let profile = state
        .storage
        .lock()
        .map_err(map_err)?
        .get_connection(&input.connection_id)
        .map_err(map_err)?
        .ok_or_else(|| "Connection not found".to_string())?;
    let session = live_session_for(&state, &input.connection_id).await?;
    let fingerprint = session.schema_fingerprint().await.map_err(map_err)?;
    if schema_cache_is_fresh(input.force, input.last_fingerprint.as_deref(), &fingerprint) {
        return Ok(SchemaSyncResponse {
            fingerprint,
            schema: None,
        });
    }
    let schema = session.introspect().await.map_err(map_err)?;
    Ok(SchemaSyncResponse {
        fingerprint,
        schema: Some(overlay_schema(schema, &profile)),
    })
}

#[tauri::command]
async fn table_preview(
    state: State<'_, AppState>,
    input: TablePreviewRequest,
) -> Result<QueryExecutionResult, String> {
    let session = session_for(&state, &input.connection_id).await?;
    session
        .preview(
            &input.schema,
            &input.table,
            input.limit,
            input.offset,
            &input.filters,
        )
        .await
        .map_err(map_err)
}

#[tauri::command]
async fn query_page(
    state: State<'_, AppState>,
    input: QueryPageRequest,
) -> Result<QueryExecutionResult, String> {
    let session = session_for(&state, &input.connection_id).await?;
    session
        .query_page(&input.sql, input.limit, input.offset, input.with_count)
        .await
        .map_err(map_err)
}

#[tauri::command]
fn sql_statement_ranges(
    state: State<'_, AppState>,
    sql: String,
    connection_id: Option<String>,
) -> Result<Vec<SqlRange>, String> {
    let dialect = match connection_id {
        Some(id) => {
            state
                .storage
                .lock()
                .map_err(map_err)?
                .get_connection(&id)
                .map_err(map_err)?
                .ok_or_else(|| "Connection not found".to_string())?
                .dialect
        }
        None => DatabaseDialect::PostgreSQL,
    };
    Ok(sql_dialect_for(dialect)?.split_ranges(&sql))
}

#[tauri::command(async)]
fn statement_risks(
    state: State<'_, AppState>,
    connection_id: String,
    text: String,
) -> Result<Vec<StatementRisk>, String> {
    let dialect = state
        .storage
        .lock()
        .map_err(map_err)?
        .get_connection(&connection_id)
        .map_err(map_err)?
        .ok_or_else(|| "Connection not found".to_string())?
        .dialect;
    Ok(match engine_for(dialect)? {
        EngineKind::Relational { sql, .. } => sql.risks(&text),
        EngineKind::Document { adapter } => adapter.risks(&text),
    })
}

fn history_item(
    profile: &ConnectionProfile,
    result: &QueryExecutionResult,
) -> Result<ActivityLogItem, String> {
    Ok(history_item_from_result(
        format!("log_{}", Uuid::new_v4()),
        profile,
        result,
        sql_dialect_for(profile.dialect)?,
    ))
}

#[tauri::command]
async fn query_execute(
    state: State<'_, AppState>,
    input: ExecuteQueryRequest,
) -> Result<QueryExecuteResponse, String> {
    let profile = state
        .storage
        .lock()
        .map_err(map_err)?
        .get_connection(&input.connection_id)
        .map_err(map_err)?
        .ok_or_else(|| "Connection not found".to_string())?;
    let session = session_for(&state, &input.connection_id).await?;
    let mut results =
        session
            .execute(&input.sql, input.page_size)
            .await
            .map_err(|err| match input.echo_limit {
                Some(limit) => clip_message(&err.to_string(), limit),
                None => map_err(err),
            })?;
    if let Some(limit) = input.echo_limit {
        for result in &mut results {
            clip_result_echo(result, limit);
        }
    }
    if input.record_history {
        let mut items = results
            .iter()
            .map(|result| history_item(&profile, result))
            .collect::<Result<Vec<_>, _>>()?;
        if input.echo_limit.is_some() {
            items = merge_insert_runs(items);
        }
        for item in &items {
            let logged = state
                .storage
                .lock()
                .map_err(map_err)?
                .insert_history(item)
                .map_err(map_err);
            // An import has already run: an error here would read as if it had not, and invite a second one.
            if input.echo_limit.is_none() {
                logged?;
            }
        }
    }
    Ok(QueryExecuteResponse { results })
}

#[tauri::command]
fn history_list(state: State<'_, AppState>) -> Result<Vec<ActivityLogItem>, String> {
    state
        .storage
        .lock()
        .map_err(map_err)?
        .list_history()
        .map_err(map_err)
}

#[tauri::command]
fn saved_queries_list(state: State<'_, AppState>) -> Result<Vec<SavedQuery>, String> {
    state
        .storage
        .lock()
        .map_err(map_err)?
        .list_saved_queries()
        .map_err(map_err)
}

#[tauri::command]
fn saved_queries_save(state: State<'_, AppState>, query: SavedQuery) -> Result<SavedQuery, String> {
    state
        .storage
        .lock()
        .map_err(map_err)?
        .upsert_saved_query(&query)
        .map_err(map_err)?;
    Ok(query)
}

#[tauri::command]
fn saved_queries_delete(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state
        .storage
        .lock()
        .map_err(map_err)?
        .delete_saved_query(&id)
        .map_err(map_err)
}

#[tauri::command]
fn saved_queries_update_tags(
    state: State<'_, AppState>,
    id: String,
    tags: Vec<String>,
) -> Result<(), String> {
    state
        .storage
        .lock()
        .map_err(map_err)?
        .update_saved_query_tags(&id, &tags)
        .map_err(map_err)
}

#[tauri::command]
fn workspace_load(state: State<'_, AppState>) -> Result<WorkspaceState, String> {
    state
        .storage
        .lock()
        .map_err(map_err)?
        .load_workspace()
        .map_err(map_err)
}

#[tauri::command]
fn workspace_save(app_state: State<'_, AppState>, state: WorkspaceState) -> Result<(), String> {
    app_state
        .storage
        .lock()
        .map_err(map_err)?
        .save_workspace(&state)
        .map_err(map_err)
}

#[tauri::command]
fn app_update_channel() -> update_channel::UpdateChannel {
    let exe = std::env::current_exe().unwrap_or_default();
    let appdir = std::env::var_os("APPDIR").map(PathBuf::from);
    let kind = update_channel::install_kind(
        std::env::consts::OS,
        std::env::var_os("APPIMAGE").is_some(),
        appdir.as_deref(),
        &exe,
        Path::new("/var/lib/dpkg/info/bizzi-db.list").exists(),
    );
    update_channel::update_channel(kind, std::env::consts::ARCH)
}

#[tauri::command]
fn settings_get(state: State<'_, AppState>) -> Result<AppSettings, String> {
    state
        .storage
        .lock()
        .map_err(map_err)?
        .load_app_settings()
        .map_err(map_err)
}

fn migrate_secrets<K: SecretStore, L: SecretStore>(
    secrets: &DualSecretStore<K, L>,
    connection_ids: &[String],
    keychain_enabled: bool,
) -> Result<(), String> {
    let keys: Vec<String> = connection_ids
        .iter()
        .flat_map(|id| secret_keys_for(id).into_iter())
        .collect();
    secrets.migrate(keychain_enabled, &keys).map_err(map_err)
}

// A zero-connection migration touches no secret, so only the probe catches a missing keyring before the setting sticks.
fn ensure_keychain_toggle(
    previous: bool,
    next: bool,
    probe: impl FnOnce() -> Result<(), StorageError>,
) -> Result<(), String> {
    if !previous && next {
        probe().map_err(|_| keychain_unavailable_message().to_string())?;
    }
    Ok(())
}

#[tauri::command]
async fn keychain_available(state: State<'_, AppState>) -> Result<bool, String> {
    let keychain = state.secrets.keychain.clone();
    Ok(
        tokio::task::spawn_blocking(move || keychain.probe().is_ok())
            .await
            .unwrap_or(false),
    )
}

#[tauri::command(async)]
fn settings_save(state: State<'_, AppState>, settings: AppSettings) -> Result<AppSettings, String> {
    let previous = state
        .storage
        .lock()
        .map_err(map_err)?
        .load_app_settings()
        .map_err(map_err)?;
    ensure_keychain_toggle(previous.keychain_enabled, settings.keychain_enabled, || {
        state.secrets.keychain.probe()
    })?;
    if previous.keychain_enabled != settings.keychain_enabled {
        let ids: Vec<String> = state
            .storage
            .lock()
            .map_err(map_err)?
            .list_connections()
            .map_err(map_err)?
            .into_iter()
            .map(|profile| profile.id)
            .collect();
        migrate_secrets(&state.secrets, &ids, settings.keychain_enabled)?;
    }
    state
        .storage
        .lock()
        .map_err(map_err)?
        .save_app_settings(&settings)
        .map_err(map_err)?;
    Ok(settings)
}

#[tauri::command]
async fn ssh_pick_private_key(title: String) -> Result<Option<String>, String> {
    let file = rfd::AsyncFileDialog::new()
        .set_title(title)
        .pick_file()
        .await;
    Ok(file.map(|handle| handle.path().to_string_lossy().into_owned()))
}

#[tauri::command]
fn log_client_error(source: String, details: String) -> Result<(), String> {
    crash_log::record(&source, &details)
}

#[tauri::command(async)]
fn main_window_show(app: AppHandle) {
    first_show::show_main_window(&app);
}

#[tauri::command]
async fn export_save_file(
    file_name: String,
    filter_label: String,
    extension: String,
    content: String,
) -> Result<Option<String>, String> {
    export::save_with_dialog(&file_name, &filter_label, &extension, content.as_bytes()).await
}

/// Raw-body variant for binary exports. The request body is the file; the
/// destination hints travel percent-encoded in headers.
#[tauri::command]
async fn export_save_bytes(request: tauri::ipc::Request<'_>) -> Result<Option<String>, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("Export payload must be raw bytes".into());
    };
    let header = |name: &str| -> Result<String, String> {
        let value = request
            .headers()
            .get(name)
            .and_then(|v| v.to_str().ok())
            .ok_or_else(|| format!("Missing {name} header"))?;
        urlencoding_decode(value)
    };
    export::save_with_dialog(
        &header("x-file-name")?,
        &header("x-filter-label")?,
        &header("x-extension")?,
        bytes,
    )
    .await
}

fn urlencoding_decode(value: &str) -> Result<String, String> {
    url::form_urlencoded::parse(format!("v={value}").as_bytes())
        .next()
        .map(|(_, v)| v.into_owned())
        .ok_or_else(|| "Invalid header encoding".to_string())
}

#[tauri::command]
fn export_reveal(path: String) -> Result<(), String> {
    tauri_plugin_opener::reveal_item_in_dir(path).map_err(map_err)
}

fn db_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(map_err)?;
    Ok(dir.join("workspace.sqlite"))
}

fn secrets_path(db_path: &std::path::Path) -> PathBuf {
    db_path
        .parent()
        .map(|dir| dir.join("secrets.json"))
        .unwrap_or_else(|| PathBuf::from("secrets.json"))
}

mod export;

#[cfg(target_os = "macos")]
mod macos;

pub fn run() {
    #[cfg(target_os = "linux")]
    platform::prepare_linux();
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    let builder =
        tauri::Builder::default().plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }));
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    let builder = tauri::Builder::default();
    let builder = builder.plugin(platform::init());

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let builder = builder
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        // Without this the OS picks the monitor on every launch, so an update's
        // relaunch can land on another screen. VISIBLE and DECORATIONS stay out:
        // the window is shown by the app and its title bar is an overlay.
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(
                    tauri_plugin_window_state::StateFlags::POSITION
                        | tauri_plugin_window_state::StateFlags::SIZE
                        | tauri_plugin_window_state::StateFlags::MAXIMIZED
                        | tauri_plugin_window_state::StateFlags::FULLSCREEN,
                )
                .build(),
        );

    builder
        .manage(first_show::FirstShow::default())
        .manage(ImportStore::default())
        .on_window_event(import::on_window_event)
        .setup(|app| {
            crash_log::install(app.handle());
            let path = db_path(app.handle())?;
            let storage = Storage::open(&path).map_err(|e| e.to_string())?;
            let secrets = DualSecretStore::new(
                KeychainSecrets::new("com.bizzidb.app"),
                FileSecrets::open(&secrets_path(&path)).map_err(|e| e.to_string())?,
            );
            app.manage(AppState {
                storage: Mutex::new(storage),
                secrets,
                sessions: tokio::sync::Mutex::new(HashMap::new()),
                tunnels: tokio::sync::Mutex::new(HashMap::new()),
                attempts: ConnectAttempts::default(),
                offered_host_keys: OfferedHostKeys::default(),
            });
            #[cfg(target_os = "macos")]
            if let Some(window) = app.get_webview_window("main") {
                macos::install(&window);
            }
            first_show::show_main_window_after_delay(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            log_client_error,
            main_window_show,
            connections_list,
            connections_save,
            connections_delete,
            connections_move,
            connections_test,
            connections_connect,
            connections_disconnect,
            ssh_host_key_trust,
            folders_list,
            folders_save,
            folders_delete,
            schema_introspect,
            schema_routine_source,
            schema_sync,
            platform_overview,
            platform_users,
            table_preview,
            query_execute,
            query_page,
            sql_statement_ranges,
            statement_risks,
            history_list,
            saved_queries_list,
            saved_queries_save,
            saved_queries_delete,
            saved_queries_update_tags,
            workspace_load,
            workspace_save,
            settings_get,
            settings_save,
            keychain_available,
            ssh_pick_private_key,
            system_fonts_list,
            app_update_channel,
            export_save_file,
            export_save_bytes,
            export_reveal,
            documents_find,
            documents_sample_fields,
            documents_run,
            documents_insert,
            documents_replace,
            documents_apply,
            documents_check,
            documents_delete,
            documents_export,
            document_statement_ranges,
            document_value_parse,
            document_filter_text,
            collection_create,
            collection_set_validator,
            collection_drop,
            collection_index_create,
            collection_index_drop,
            import_pick_file,
            import_parse,
            import_rows,
            import_release
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            #[cfg(target_os = "macos")]
            macos::handle_run_event(app, &event);
            #[cfg(not(target_os = "macos"))]
            let _ = (app, event);
        });
}

#[cfg(test)]
mod tests {
    use super::*;
    use db_storage::InMemorySecrets;

    fn failing_probe() -> Result<(), StorageError> {
        Err(StorageError::msg("x"))
    }

    #[test]
    fn a_newer_connect_or_disconnect_outdates_an_older_attempt() {
        let attempts = ConnectAttempts::default();
        let first = attempts.begin("a").unwrap();
        assert!(attempts.is_latest("a", first).unwrap());
        attempts.begin("b").unwrap();
        assert!(attempts.is_latest("a", first).unwrap());
        let second = attempts.begin("a").unwrap();
        assert!(!attempts.is_latest("a", first).unwrap());
        assert!(attempts.is_latest("a", second).unwrap());
    }

    const HOST_KEY: &str =
        "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIL+3cZ+e/ay8mJKKacirOFUznLZ+9yy2XDtCu541gPhu";

    #[test]
    fn only_the_key_the_user_read_about_can_be_trusted() {
        let key = HostKey::parse(HOST_KEY).unwrap();
        let fingerprint = key.info().fingerprint;
        let offered = OfferedHostKeys::default();
        assert!(offered.accept("bastion", 22, &fingerprint).is_err());

        offered.remember("bastion", 22, key.clone()).unwrap();
        assert!(offered.accept("bastion", 22, "SHA256:other").is_err());
        offered.remember("bastion", 22, key.clone()).unwrap();
        assert!(offered.accept("bastion", 2222, &fingerprint).is_err());
        assert_eq!(offered.accept("bastion", 22, &fingerprint).unwrap(), key);
        assert!(offered.accept("bastion", 22, &fingerprint).is_err());
    }

    #[test]
    fn a_connect_error_is_a_message_or_a_host_key_question() {
        let message = ConnectError::from("Not connected".to_string());
        assert_eq!(serde_json::to_value(message).unwrap(), "Not connected");

        let question = ConnectError::HostKey {
            ssh_host_key: Box::new(SshHostKeyQuestion {
                host: "bastion".into(),
                port: 22,
                offered: HostKey::parse(HOST_KEY).unwrap().info(),
                trusted: None,
            }),
        };
        assert_eq!(
            serde_json::to_value(question).unwrap(),
            serde_json::json!({ "sshHostKey": {
                "host": "bastion",
                "port": 22,
                "offered": {
                    "algorithm": "ssh-ed25519",
                    "fingerprint": "SHA256:fU2pYKrDIiKJjZLuSs1/4VdN+SlNvRdZi+B+FIPQzZQ",
                },
                "trusted": null,
            } })
        );
    }

    #[test]
    fn enabling_keychain_is_refused_when_unavailable_even_with_no_connections() {
        let err = ensure_keychain_toggle(false, true, failing_probe).unwrap_err();
        assert!(err.contains("not available"));
        assert!(ensure_keychain_toggle(false, true, || Ok(())).is_ok());
    }

    // A sync command runs on the main thread, and the keyring probe can wait on D-Bus activation.
    #[test]
    fn settings_save_runs_off_the_main_thread() {
        assert!(include_str!("lib.rs").contains("#[tauri::command(async)]\nfn settings_save("));
    }

    #[test]
    fn statement_risks_runs_off_the_main_thread() {
        assert!(include_str!("lib.rs").contains("#[tauri::command(async)]\nfn statement_risks("));
    }

    // On the main thread it would run ahead of the theme change the page has just queued.
    #[test]
    fn main_window_show_runs_off_the_main_thread() {
        assert!(include_str!("lib.rs").contains("#[tauri::command(async)]\nfn main_window_show("));
    }

    #[test]
    fn every_supported_engine_is_registered_once() {
        use db_core::engine_specs;
        for spec in engine_specs() {
            let found = registered_engines()
                .iter()
                .filter(|engine| engine.dialect == spec.dialect)
                .count();
            if spec.supported {
                assert_eq!(found, 1, "{}", spec.label);
                let kind_paradigm = match engine_for(spec.dialect).unwrap() {
                    EngineKind::Relational { .. } => Paradigm::Relational,
                    EngineKind::Document { .. } => Paradigm::Document,
                };
                assert_eq!(kind_paradigm, paradigm_of(spec.dialect), "{}", spec.label);
                match paradigm_of(spec.dialect) {
                    Paradigm::Relational => {
                        assert!(adapter_for(spec.dialect).is_ok(), "{}", spec.label);
                        assert!(sql_dialect_for(spec.dialect).is_ok(), "{}", spec.label);
                        assert!(
                            document_adapter_for(spec.dialect).is_err(),
                            "{}",
                            spec.label
                        );
                    }
                    Paradigm::Document => {
                        assert!(document_adapter_for(spec.dialect).is_ok(), "{}", spec.label);
                        assert!(adapter_for(spec.dialect).is_err(), "{}", spec.label);
                        assert!(sql_dialect_for(spec.dialect).is_err(), "{}", spec.label);
                    }
                }
            } else {
                assert_eq!(found, 0, "{}", spec.label);
                assert!(sql_dialect_for(spec.dialect).is_err(), "{}", spec.label);
                assert!(
                    document_adapter_for(spec.dialect).is_err(),
                    "{}",
                    spec.label
                );
            }
        }
    }

    #[test]
    fn mongodb_is_supported_and_registered() {
        assert!(db_core::dialect_is_supported(DatabaseDialect::MongoDB));
        assert!(document_adapter_for(DatabaseDialect::MongoDB).is_ok());
        let sql = adapter_for(DatabaseDialect::MongoDB).err().unwrap();
        assert!(sql.contains("is a document database; SQL is not available"));
        let dialect = sql_dialect_for(DatabaseDialect::MongoDB).err().unwrap();
        assert!(dialect.contains("is a document database; SQL is not available"));
    }

    struct StubSql;

    #[async_trait::async_trait]
    impl Session for StubSql {
        async fn introspect(&self) -> Result<DatabaseSchema, db_core::AdapterError> {
            unimplemented!()
        }
        async fn schema_fingerprint(&self) -> Result<String, db_core::AdapterError> {
            unimplemented!()
        }
        async fn execute(
            &self,
            _sql: &str,
            _page_size: Option<i64>,
        ) -> Result<Vec<QueryExecutionResult>, db_core::AdapterError> {
            unimplemented!()
        }
        async fn query_page(
            &self,
            _sql: &str,
            _limit: i64,
            _offset: i64,
            _with_count: bool,
        ) -> Result<QueryExecutionResult, db_core::AdapterError> {
            unimplemented!()
        }
        async fn preview(
            &self,
            _schema: &str,
            _table: &str,
            _limit: i64,
            _offset: i64,
            _filters: &[db_core::TableFilter],
        ) -> Result<QueryExecutionResult, db_core::AdapterError> {
            unimplemented!()
        }
    }

    struct StubDoc;

    #[async_trait::async_trait]
    impl DocumentSession for StubDoc {
        async fn introspect(&self) -> Result<DatabaseSchema, db_core::AdapterError> {
            unimplemented!()
        }
        async fn schema_fingerprint(&self) -> Result<String, db_core::AdapterError> {
            unimplemented!()
        }
        async fn find(
            &self,
            _req: &db_core::FindRequest,
        ) -> Result<db_core::DocumentPage, db_core::AdapterError> {
            unimplemented!()
        }
        async fn sample_fields(
            &self,
            _ns: &db_core::Namespace,
            _size: u32,
        ) -> Result<db_core::FieldSample, db_core::AdapterError> {
            unimplemented!()
        }
        async fn run(
            &self,
            _database: &str,
            _text: &str,
            _page_size: i64,
        ) -> Result<Vec<db_core::DocumentCommandResult>, db_core::AdapterError> {
            unimplemented!()
        }
        async fn insert(
            &self,
            _ns: &db_core::Namespace,
            _document: &str,
        ) -> Result<db_core::DocValue, db_core::AdapterError> {
            unimplemented!()
        }
        async fn replace(
            &self,
            _ns: &db_core::Namespace,
            _original: &str,
            _replacement: &str,
        ) -> Result<(), db_core::AdapterError> {
            unimplemented!()
        }
        async fn delete(
            &self,
            _ns: &db_core::Namespace,
            _ids: &[String],
        ) -> Result<u64, db_core::AdapterError> {
            unimplemented!()
        }
        async fn apply(
            &self,
            _ns: &db_core::Namespace,
            _ops: &[db_core::DocumentOp],
        ) -> Result<Vec<db_core::DocumentOpResult>, db_core::AdapterError> {
            unimplemented!()
        }
        async fn create_collection(
            &self,
            _ns: &db_core::Namespace,
            _validator: Option<&db_core::CollectionValidator>,
        ) -> Result<(), db_core::AdapterError> {
            unimplemented!()
        }
        async fn set_validator(
            &self,
            _ns: &db_core::Namespace,
            _validator: Option<&db_core::CollectionValidator>,
        ) -> Result<(), db_core::AdapterError> {
            unimplemented!()
        }
        async fn drop_collection(
            &self,
            _ns: &db_core::Namespace,
        ) -> Result<(), db_core::AdapterError> {
            unimplemented!()
        }
        async fn create_index(
            &self,
            _ns: &db_core::Namespace,
            _draft: &db_core::IndexDraft,
        ) -> Result<String, db_core::AdapterError> {
            unimplemented!()
        }
        async fn drop_index(
            &self,
            _ns: &db_core::Namespace,
            _name: &str,
        ) -> Result<(), db_core::AdapterError> {
            unimplemented!()
        }
        async fn export(
            &self,
            _req: &db_core::DocumentExportRequest,
        ) -> Result<Vec<u8>, db_core::AdapterError> {
            unimplemented!()
        }
    }

    #[test]
    fn relational_commands_refuse_a_document_session() {
        let err = relational(LiveSession::Document(Arc::new(StubDoc))).err();
        assert!(err.unwrap().contains("document database"));
        assert!(relational(LiveSession::Relational(Arc::new(StubSql))).is_ok());
    }

    #[test]
    fn document_commands_refuse_a_sql_session() {
        let err = document(LiveSession::Relational(Arc::new(StubSql))).err();
        assert!(err.unwrap().contains("SQL database"));
        assert!(document(LiveSession::Document(Arc::new(StubDoc))).is_ok());
    }

    #[test]
    fn keychain_probe_only_runs_when_turning_it_on() {
        assert!(ensure_keychain_toggle(true, false, failing_probe).is_ok());
        assert!(ensure_keychain_toggle(true, true, failing_probe).is_ok());
        assert!(ensure_keychain_toggle(false, false, failing_probe).is_ok());
    }

    fn memory_secrets() -> DualSecretStore<InMemorySecrets, InMemorySecrets> {
        DualSecretStore::new(InMemorySecrets::default(), InMemorySecrets::default())
    }

    fn save_input() -> SaveConnectionInput {
        serde_json::from_value(serde_json::json!({
            "name": "Test",
            "dialect": "PostgreSQL",
            "host": "localhost",
            "port": 5432,
            "database": "shop",
            "user": "postgres",
            "password": "",
            "poolSize": 4,
            "environment": "development",
        }))
        .unwrap()
    }

    fn stored(store: &impl SecretStore, key: &str) -> Option<String> {
        store.get_password(key).unwrap()
    }

    #[test]
    fn an_empty_password_keeps_the_stored_one() {
        for keychain_enabled in [true, false] {
            let secrets = memory_secrets();
            let mut input = save_input();
            input.password = "old".into();
            store_secrets(&secrets, "c1", &input, keychain_enabled).unwrap();
            input.password = String::new();
            store_secrets(&secrets, "c1", &input, keychain_enabled).unwrap();

            let (used, unused) = if keychain_enabled {
                (&secrets.keychain, &secrets.local)
            } else {
                (&secrets.local, &secrets.keychain)
            };
            assert_eq!(stored(used, "c1").as_deref(), Some("old"));
            assert_eq!(stored(unused, "c1"), None);
        }
    }

    #[test]
    fn the_ssh_secret_follows_the_auth_method() {
        for (ssh_auth, expected) in [
            (SshAuthMethod::Password, "p"),
            (SshAuthMethod::PrivateKey, "k"),
        ] {
            let secrets = memory_secrets();
            let mut input = save_input();
            input.ssh_auth = ssh_auth;
            input.ssh_password = "p".into();
            input.ssh_passphrase = "k".into();
            store_secrets(&secrets, "c1", &input, false).unwrap();

            assert_eq!(
                stored(&secrets.local, &ssh_secret_key("c1")).as_deref(),
                Some(expected)
            );
        }
    }

    #[test]
    fn deleting_a_connection_removes_both_secrets() {
        for keychain_enabled in [true, false] {
            let secrets = memory_secrets();
            let mut input = save_input();
            input.password = "old".into();
            input.ssh_password = "p".into();
            store_secrets(&secrets, "c1", &input, keychain_enabled).unwrap();
            let keys = ["c1".to_string(), ssh_secret_key("c1")];
            // Compared as booleans, so that a failure does not print a secret.
            let present = |key: &String| secrets.get(keychain_enabled, key).unwrap().is_some();
            assert_eq!(keys.each_ref().map(present), [true, true]);

            delete_secrets(&secrets, "c1", keychain_enabled).unwrap();
            assert_eq!(keys.each_ref().map(present), [false, false]);
        }
    }

    #[test]
    fn switching_to_the_keychain_moves_both_secrets_of_every_connection() {
        let secrets = memory_secrets();
        let ids = ["c1".to_string(), "c2".to_string()];
        let mut input = save_input();
        input.password = "old".into();
        input.ssh_password = "p".into();
        for id in &ids {
            store_secrets(&secrets, id, &input, false).unwrap();
        }
        migrate_secrets(&secrets, &ids, true).unwrap();

        // `get` would move a secret by itself, so the two backends are read directly.
        for id in &ids {
            for (key, value) in [(id.clone(), "old"), (ssh_secret_key(id), "p")] {
                assert_eq!(stored(&secrets.keychain, &key).as_deref(), Some(value));
                assert_eq!(stored(&secrets.local, &key), None);
            }
        }
    }
}
