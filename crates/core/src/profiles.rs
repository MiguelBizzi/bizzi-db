use crate::adapter::{ConnectConfig, SshTunnelAuth, SshTunnelConfig};
use crate::sql::SqlDialect;
use crate::types::{
    ActivityLogItem, ConnectionProfile, ConnectionStatus, DatabaseDialect, DatabaseSchema,
    HistoryStatus, QueryExecutionResult, SaveConnectionInput, SshAuthMethod,
};

pub use crate::engines::{database_required, dialect_is_supported, dialect_label};
use crate::engines::{paradigm_of, validate_params, Paradigm};

pub const MIN_POOL_SIZE: u32 = 1;
pub const MAX_POOL_SIZE: u32 = 32;

pub fn clamp_pool_size(size: u32) -> u32 {
    size.clamp(MIN_POOL_SIZE, MAX_POOL_SIZE)
}

pub fn validate_folder_name(name: &str) -> Result<String, String> {
    let trimmed = name.trim().to_string();
    if trimmed.is_empty() {
        return Err("Folder name is required".into());
    }
    Ok(trimmed)
}

pub fn validate_save_input(
    input: &SaveConnectionInput,
    keychain_enabled: bool,
) -> Result<(), String> {
    if input.host.trim().is_empty() {
        return Err("Host is required".into());
    }
    if input.dialect == DatabaseDialect::SQLServer && input.host.contains('\\') {
        return Err("SQL Server named instances are not supported. Use a host and a port.".into());
    }
    if input.port == 0 {
        return Err("Port must be between 1 and 65535".into());
    }
    if !dialect_is_supported(input.dialect) {
        return Err(format!("{} is not supported", dialect_label(input.dialect)));
    }
    if database_required(input.dialect) && input.database.trim().is_empty() {
        return Err("Database is required".into());
    }
    if input.user.trim().is_empty() && paradigm_of(input.dialect) != Paradigm::Document {
        return Err("Username is required".into());
    }
    validate_params(input.dialect, &input.params, input.ssh_enabled)?;
    validate_ssh_save_input(input, keychain_enabled)?;
    Ok(())
}

pub fn validate_ssh_save_input(
    input: &SaveConnectionInput,
    keychain_enabled: bool,
) -> Result<(), String> {
    if !input.ssh_enabled {
        return Ok(());
    }
    if input.ssh_host.trim().is_empty() {
        return Err("SSH host is required".into());
    }
    if input.ssh_port == 0 {
        return Err("SSH port must be between 1 and 65535".into());
    }
    if input.ssh_user.trim().is_empty() {
        return Err("SSH username is required".into());
    }
    match input.ssh_auth {
        SshAuthMethod::Password => {
            if !keychain_enabled {
                return Err(if cfg!(windows) {
                    "SSH password authentication requires the Windows Credential Manager"
                } else {
                    "SSH password authentication requires the system keychain"
                }
                .into());
            }
            if input.ssh_password.is_empty() && input.id.is_none() {
                return Err("SSH password is required".into());
            }
        }
        SshAuthMethod::PrivateKey => {
            if input
                .ssh_key_path
                .as_deref()
                .map(str::trim)
                .unwrap_or("")
                .is_empty()
            {
                return Err("SSH private key is required".into());
            }
        }
    }
    Ok(())
}

pub fn ssh_secret_key(connection_id: &str) -> String {
    format!("{connection_id}:ssh")
}

pub fn resolve_optional_secret(typed: &str, stored: Option<String>) -> Option<String> {
    if !typed.is_empty() {
        Some(typed.to_string())
    } else {
        stored
    }
}

pub fn ssh_tunnel_from_save(
    input: &SaveConnectionInput,
    stored_ssh_secret: Option<String>,
) -> Result<Option<SshTunnelConfig>, String> {
    if !input.ssh_enabled {
        return Ok(None);
    }
    let secret = resolve_optional_secret(
        match input.ssh_auth {
            SshAuthMethod::Password => &input.ssh_password,
            SshAuthMethod::PrivateKey => &input.ssh_passphrase,
        },
        stored_ssh_secret,
    );
    let auth = match input.ssh_auth {
        SshAuthMethod::Password => {
            let password = secret.ok_or_else(|| "SSH password is required".to_string())?;
            SshTunnelAuth::Password { password }
        }
        SshAuthMethod::PrivateKey => {
            let path = input
                .ssh_key_path
                .as_deref()
                .map(str::trim)
                .filter(|path| !path.is_empty())
                .ok_or_else(|| "SSH private key is required".to_string())?
                .to_string();
            SshTunnelAuth::PrivateKey {
                path,
                passphrase: secret,
            }
        }
    };
    Ok(Some(SshTunnelConfig {
        host: input.ssh_host.trim().to_string(),
        port: input.ssh_port,
        user: input.ssh_user.trim().to_string(),
        auth,
    }))
}

pub fn ssh_tunnel_from_profile(
    profile: &ConnectionProfile,
    stored_ssh_secret: Option<String>,
) -> Result<Option<SshTunnelConfig>, String> {
    if !profile.ssh_enabled {
        return Ok(None);
    }
    let auth = match profile.ssh_auth {
        SshAuthMethod::Password => {
            let password =
                stored_ssh_secret.ok_or_else(|| "SSH password is required".to_string())?;
            SshTunnelAuth::Password { password }
        }
        SshAuthMethod::PrivateKey => {
            let path = profile
                .ssh_key_path
                .as_deref()
                .map(str::trim)
                .filter(|path| !path.is_empty())
                .ok_or_else(|| "SSH private key is required".to_string())?
                .to_string();
            SshTunnelAuth::PrivateKey {
                path,
                passphrase: stored_ssh_secret,
            }
        }
    };
    Ok(Some(SshTunnelConfig {
        host: profile.ssh_host.trim().to_string(),
        port: profile.ssh_port,
        user: profile.ssh_user.trim().to_string(),
        auth,
    }))
}

pub fn connect_config_from_profile(
    profile: &ConnectionProfile,
    password: String,
    tunnel_port: Option<u16>,
) -> ConnectConfig {
    let mut params = profile.params.clone();
    // A tunnel reaches one host; replica-set discovery would hand the driver
    // member addresses that only resolve inside the remote network.
    if tunnel_port.is_some() && paradigm_of(profile.dialect) == Paradigm::Document {
        params.insert("directConnection".into(), "true".into());
    }
    ConnectConfig {
        dialect: profile.dialect,
        host: if tunnel_port.is_some() {
            "127.0.0.1".into()
        } else {
            profile.host.clone()
        },
        port: tunnel_port.unwrap_or(profile.port),
        database: profile.database.clone(),
        user: profile.user.clone(),
        password,
        ssl_mode: profile.ssl_mode,
        pool_size: profile.pool_size,
        params,
    }
}

/// A document-engine server without a username is unauthenticated, so there is no password to hold.
pub fn password_required(dialect: DatabaseDialect, user: &str) -> bool {
    paradigm_of(dialect) != Paradigm::Document || !user.trim().is_empty()
}

pub fn new_connection_requires_password(input: &SaveConnectionInput) -> bool {
    input.password.is_empty() && input.id.is_none() && password_required(input.dialect, &input.user)
}

/// The password for a saved profile; a missing secret is only an error when one is required.
pub fn resolve_stored_password(
    dialect: DatabaseDialect,
    user: &str,
    stored: Option<String>,
) -> Result<String, String> {
    match stored {
        Some(password) => Ok(password),
        None if !password_required(dialect, user) => Ok(String::new()),
        None => Err("No password stored for this connection".into()),
    }
}

pub fn resolve_connection_password(
    input: &SaveConnectionInput,
    stored: Option<String>,
) -> Result<String, String> {
    if !input.password.is_empty() {
        return Ok(input.password.clone());
    }
    if input.id.is_some() {
        return resolve_stored_password(input.dialect, &input.user, stored);
    }
    if password_required(input.dialect, &input.user) {
        return Err("Password is required".into());
    }
    Ok(String::new())
}

pub fn profile_from_save_input(input: SaveConnectionInput, id: String) -> ConnectionProfile {
    ConnectionProfile {
        id,
        name: input.name,
        dialect: input.dialect,
        host: input.host,
        port: input.port,
        database: input.database,
        user: input.user,
        ssl_mode: input.ssl_mode,
        pool_size: clamp_pool_size(input.pool_size),
        environment: input.environment,
        status: ConnectionStatus::Disconnected,
        folder_id: input.folder_id.and_then(|id| {
            let trimmed = id.trim().to_string();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed)
            }
        }),
        sort_order: 0,
        ssh_enabled: input.ssh_enabled,
        ssh_host: input.ssh_host.trim().to_string(),
        ssh_port: if input.ssh_port == 0 {
            22
        } else {
            input.ssh_port
        },
        ssh_user: input.ssh_user.trim().to_string(),
        ssh_auth: input.ssh_auth,
        ssh_key_path: input.ssh_key_path.and_then(|path| {
            let trimmed = path.trim().to_string();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed)
            }
        }),
        params: input.params,
    }
}

pub fn overlay_schema(mut schema: DatabaseSchema, profile: &ConnectionProfile) -> DatabaseSchema {
    schema.id = profile.id.clone();
    schema.name = profile.name.clone();
    schema.connection_host = profile.host.clone();
    schema.connection_port = profile.port;
    schema.environment = profile.environment;
    schema.status = ConnectionStatus::Connected;
    schema
}

pub fn history_item_from_result(
    id: String,
    profile: &ConnectionProfile,
    result: &QueryExecutionResult,
    dialect: &dyn SqlDialect,
) -> ActivityLogItem {
    ActivityLogItem {
        id,
        timestamp: result.timestamp.clone(),
        database_name: profile.name.clone(),
        query: result.query.clone(),
        query_type: dialect.classify(&result.query).into(),
        execution_time_ms: result.execution_time_ms,
        rows_affected: result.affected_rows.unwrap_or(0),
        status: if result.error.is_some() {
            HistoryStatus::Error
        } else {
            HistoryStatus::Success
        },
        error_message: result.error.clone(),
        user: profile.user.clone(),
    }
}

/// The table an `INSERT INTO` names, as written; `None` when the text ends before the name does.
fn insert_target(sql: &str) -> Option<&str> {
    const VERB: &str = "insert into ";
    let sql = sql.trim_start();
    let name = sql
        .get(..VERB.len())
        .filter(|verb| verb.eq_ignore_ascii_case(VERB))
        .and_then(|_| sql.get(VERB.len()..))?;
    let mut chars = name.char_indices().peekable();
    let mut close = None;
    while let Some((at, c)) = chars.next() {
        match (close, c) {
            // A doubled closing quote is part of the name.
            (Some(end), _) if c == end => {
                if chars.next_if(|&(_, next)| next == end).is_none() {
                    close = None;
                }
            }
            (Some(_), _) => {}
            (None, '"' | '`') => close = Some(c),
            (None, '[') => close = Some(']'),
            (None, '(') => return Some(&name[..at]),
            (None, _) if c.is_whitespace() => return Some(&name[..at]),
            (None, _) => {}
        }
    }
    None
}

/// Joins each run of successful inserts into one table, so that an import is one
/// entry with all of its rows instead of one per statement.
pub fn merge_insert_runs(items: Vec<ActivityLogItem>) -> Vec<ActivityLogItem> {
    let mut merged: Vec<ActivityLogItem> = Vec::with_capacity(items.len());
    for item in items {
        match merged.last_mut() {
            Some(last)
                if last.status == HistoryStatus::Success
                    && item.status == HistoryStatus::Success
                    && insert_target(&last.query).is_some()
                    && insert_target(&last.query) == insert_target(&item.query) =>
            {
                last.rows_affected += item.rows_affected;
                last.execution_time_ms += item.execution_time_ms;
            }
            _ => merged.push(item),
        }
    }
    merged
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::{DatabaseDialect, Environment, HistoryQueryType, SshAuthMethod, SslMode};

    fn save_input(password: &str, id: Option<&str>, pool_size: u32) -> SaveConnectionInput {
        SaveConnectionInput {
            id: id.map(str::to_string),
            name: "Local".into(),
            dialect: DatabaseDialect::PostgreSQL,
            host: "127.0.0.1".into(),
            port: 5432,
            database: "app".into(),
            user: "postgres".into(),
            password: password.into(),
            ssl_mode: SslMode::Disabled,
            pool_size,
            environment: Environment::Development,
            folder_id: None,
            ssh_enabled: false,
            ssh_host: String::new(),
            ssh_port: 22,
            ssh_user: String::new(),
            ssh_auth: SshAuthMethod::Password,
            ssh_key_path: None,
            ssh_password: String::new(),
            ssh_passphrase: String::new(),
            params: Default::default(),
        }
    }

    fn profile() -> ConnectionProfile {
        profile_from_save_input(save_input("secret", Some("c1"), 8), "c1".into())
    }

    #[test]
    fn new_connection_requires_password_unless_updating() {
        assert!(new_connection_requires_password(&save_input("", None, 4)));
        assert!(!new_connection_requires_password(&save_input("x", None, 4)));
        assert!(!new_connection_requires_password(&save_input(
            "",
            Some("c1"),
            4
        )));
    }

    #[test]
    fn resolve_connection_password_prefers_typed_then_stored_on_update() {
        assert_eq!(
            resolve_connection_password(&save_input("typed", None, 4), None).unwrap(),
            "typed"
        );
        assert_eq!(
            resolve_connection_password(&save_input("", Some("c1"), 4), Some("stored".into()))
                .unwrap(),
            "stored"
        );
        assert_eq!(
            resolve_connection_password(&save_input("", None, 4), None).unwrap_err(),
            "Password is required"
        );
        assert_eq!(
            resolve_connection_password(&save_input("", Some("c1"), 4), None).unwrap_err(),
            "No password stored for this connection"
        );
    }

    #[test]
    fn profile_from_save_input_clamps_pool_size() {
        let profile = profile_from_save_input(save_input("secret", None, 0), "conn_1".into());
        assert_eq!(profile.pool_size, 1);
        assert_eq!(profile.status, ConnectionStatus::Disconnected);
        assert_eq!(profile.id, "conn_1");
        let huge = profile_from_save_input(save_input("secret", None, 10_000), "conn_2".into());
        assert_eq!(huge.pool_size, MAX_POOL_SIZE);
        assert_eq!(clamp_pool_size(8), 8);
        assert!(profile.folder_id.is_none());
        let mut with_folder = save_input("secret", None, 4);
        with_folder.folder_id = Some("  folder_1  ".into());
        let assigned = profile_from_save_input(with_folder, "conn_3".into());
        assert_eq!(assigned.folder_id.as_deref(), Some("folder_1"));
    }

    #[test]
    fn validate_folder_name_trims_and_rejects_blank() {
        assert_eq!(validate_folder_name("  Prod  ").unwrap(), "Prod");
        assert_eq!(
            validate_folder_name("   ").unwrap_err(),
            "Folder name is required"
        );
    }

    #[test]
    fn document_profile_may_omit_user() {
        let mut mongo = save_input("", None, 8);
        mongo.dialect = DatabaseDialect::MongoDB;
        mongo.user = String::new();
        mongo.database = String::new();
        assert!(validate_save_input(&mongo, false).is_ok());
        assert!(!new_connection_requires_password(&mongo));
        assert_eq!(resolve_connection_password(&mongo, None).unwrap(), "");
        assert_eq!(
            resolve_stored_password(DatabaseDialect::MongoDB, "", None).unwrap(),
            ""
        );

        mongo.user = "ann".into();
        assert!(new_connection_requires_password(&mongo));
        assert_eq!(
            resolve_stored_password(DatabaseDialect::MongoDB, "ann", None).unwrap_err(),
            "No password stored for this connection"
        );

        let mut pg = save_input("", None, 8);
        pg.user = String::new();
        assert_eq!(
            validate_save_input(&pg, false).unwrap_err(),
            "Username is required"
        );
        assert!(resolve_stored_password(DatabaseDialect::PostgreSQL, "", None).is_err());
    }

    #[test]
    fn validate_save_input_rejects_empty_fields_and_port_zero() {
        let ok = save_input("secret", None, 8);
        assert!(validate_save_input(&ok, false).is_ok());

        let mut missing_host = ok.clone();
        missing_host.host = "  ".into();
        assert_eq!(
            validate_save_input(&missing_host, false).unwrap_err(),
            "Host is required"
        );

        let mut bad_port = ok.clone();
        bad_port.port = 0;
        assert!(validate_save_input(&bad_port, false)
            .unwrap_err()
            .contains("Port must be"));

        let mut missing_db = ok.clone();
        missing_db.database = String::new();
        assert_eq!(
            validate_save_input(&missing_db, false).unwrap_err(),
            "Database is required"
        );

        let mut missing_user = ok.clone();
        missing_user.user = " ".into();
        assert_eq!(
            validate_save_input(&missing_user, false).unwrap_err(),
            "Username is required"
        );

        let mut sqlite = ok.clone();
        sqlite.dialect = DatabaseDialect::SQLite;
        assert_eq!(
            validate_save_input(&sqlite, false).unwrap_err(),
            "SQLite is not supported"
        );

        let mut mysql = ok.clone();
        mysql.dialect = DatabaseDialect::MySQL;
        mysql.database.clear();
        mysql.port = 3306;
        assert!(validate_save_input(&mysql, false).is_ok());

        let mut named = ok.clone();
        named.dialect = DatabaseDialect::SQLServer;
        named.host = r"localhost\SQLEXPRESS".into();
        assert_eq!(
            validate_save_input(&named, false).unwrap_err(),
            "SQL Server named instances are not supported. Use a host and a port."
        );
    }

    #[test]
    fn validate_save_input_requires_ssh_fields_and_keychain_for_password() {
        let mut ssh = save_input("secret", None, 8);
        ssh.ssh_enabled = true;
        ssh.ssh_host = "bastion".into();
        ssh.ssh_user = "jump".into();
        ssh.ssh_auth = SshAuthMethod::Password;
        ssh.ssh_password = "ssh-secret".into();
        assert_eq!(
            validate_save_input(&ssh, false).unwrap_err(),
            if cfg!(windows) {
                "SSH password authentication requires the Windows Credential Manager"
            } else {
                "SSH password authentication requires the system keychain"
            }
        );
        assert!(validate_save_input(&ssh, true).is_ok());

        ssh.ssh_password.clear();
        assert_eq!(
            validate_save_input(&ssh, true).unwrap_err(),
            "SSH password is required"
        );

        ssh.id = Some("c1".into());
        assert!(validate_save_input(&ssh, true).is_ok());

        let mut key = save_input("secret", None, 8);
        key.ssh_enabled = true;
        key.ssh_host = "bastion".into();
        key.ssh_user = "jump".into();
        key.ssh_auth = SshAuthMethod::PrivateKey;
        assert_eq!(
            validate_save_input(&key, false).unwrap_err(),
            "SSH private key is required"
        );
        key.ssh_key_path = Some(" /tmp/id_ed25519 ".into());
        assert!(validate_save_input(&key, false).is_ok());
    }

    #[test]
    fn ssh_tunnel_from_save_builds_auth_and_skips_when_disabled() {
        let input = save_input("secret", None, 8);
        assert!(ssh_tunnel_from_save(&input, None).unwrap().is_none());

        let mut ssh = input.clone();
        ssh.ssh_enabled = true;
        ssh.ssh_host = " bastion ".into();
        ssh.ssh_user = " jump ".into();
        ssh.ssh_password = "typed".into();
        let tunnel = ssh_tunnel_from_save(&ssh, Some("stored".into()))
            .unwrap()
            .expect("tunnel");
        assert_eq!(tunnel.host, "bastion");
        assert_eq!(tunnel.user, "jump");
        match tunnel.auth {
            crate::adapter::SshTunnelAuth::Password { password } => {
                assert_eq!(password, "typed")
            }
            _ => panic!("expected password auth"),
        }

        ssh.ssh_password.clear();
        let stored = ssh_tunnel_from_save(&ssh, Some("stored".into()))
            .unwrap()
            .expect("tunnel");
        match stored.auth {
            crate::adapter::SshTunnelAuth::Password { password } => {
                assert_eq!(password, "stored")
            }
            _ => panic!("expected password auth"),
        }
    }

    #[test]
    fn ssh_secret_key_namespaces_per_connection() {
        assert_eq!(ssh_secret_key("c1"), "c1:ssh");
    }

    #[test]
    fn connect_config_from_profile_rewrites_host_through_tunnel() {
        let mut profile = profile();
        profile.host = "db.example.com".into();
        profile.port = 5432;
        let direct = connect_config_from_profile(&profile, "secret".into(), None);
        assert_eq!(direct.host, "db.example.com");
        assert_eq!(direct.port, 5432);
        assert_eq!(direct.dialect, DatabaseDialect::PostgreSQL);
        assert_eq!(direct.ssl_mode, crate::types::SslMode::Disabled);

        let tunneled = connect_config_from_profile(&profile, "secret".into(), Some(61_001));
        assert_eq!(tunneled.host, "127.0.0.1");
        assert_eq!(tunneled.port, 61_001);
        assert_eq!(tunneled.password, "secret");
    }

    #[test]
    fn tunnelled_document_profile_forces_direct_connection() {
        let mut mongo = profile();
        mongo.dialect = DatabaseDialect::MongoDB;
        let direct = connect_config_from_profile(&mongo, "s".into(), None);
        assert!(!direct.params.contains_key("directConnection"));
        let tunnelled = connect_config_from_profile(&mongo, "s".into(), Some(61_001));
        assert_eq!(tunnelled.params["directConnection"], "true");

        let relational = connect_config_from_profile(&profile(), "s".into(), Some(61_001));
        assert!(relational.params.is_empty());
    }

    #[test]
    fn overlay_schema_copies_connection_identity() {
        let schema = overlay_schema(
            DatabaseSchema {
                id: "db".into(),
                name: "db".into(),
                dialect: DatabaseDialect::PostgreSQL,
                version: "16".into(),
                connection_host: String::new(),
                connection_port: 0,
                environment: Environment::Staging,
                status: ConnectionStatus::Disconnected,
                tables: vec![],
                routines: vec![],
                languages: vec![],
                server_version_num: None,
                total_size_mb: 0.0,
                active_connections: 0,
                queries_per_second: 0.0,
                paradigm: crate::Paradigm::Relational,
                collections: vec![],
            },
            &profile(),
        );
        assert_eq!(schema.id, "c1");
        assert_eq!(schema.name, "Local");
        assert_eq!(schema.connection_host, "127.0.0.1");
        assert_eq!(schema.connection_port, 5432);
        assert_eq!(schema.environment, Environment::Development);
        assert_eq!(schema.status, ConnectionStatus::Connected);
    }

    #[test]
    fn history_item_classifies_sql_and_errors() {
        let ok = history_item_from_result(
            "log_1".into(),
            &profile(),
            &QueryExecutionResult {
                id: "r1".into(),
                query: "INSERT INTO t VALUES (1)".into(),
                timestamp: "2026-01-01T00:00:00Z".into(),
                execution_time_ms: 4,
                affected_rows: Some(1),
                matched_rows: None,
                columns: None,
                column_keys: None,
                binary_columns: None,
                rows: None,
                error: None,
                error_info: None,
                page_size: None,
                page_offset: None,
                total_rows: None,
            },
            &crate::sql::PostgresSql,
        );
        assert_eq!(ok.query_type, HistoryQueryType::Insert);
        assert_eq!(ok.status, HistoryStatus::Success);

        let err = history_item_from_result(
            "log_2".into(),
            &profile(),
            &QueryExecutionResult {
                id: "r2".into(),
                query: "SELECT 1".into(),
                timestamp: "2026-01-01T00:00:00Z".into(),
                execution_time_ms: 1,
                affected_rows: None,
                matched_rows: None,
                columns: None,
                column_keys: None,
                binary_columns: None,
                rows: None,
                error: Some("boom".into()),
                error_info: None,
                page_size: None,
                page_offset: None,
                total_rows: None,
            },
            &crate::sql::PostgresSql,
        );
        assert_eq!(err.status, HistoryStatus::Error);
        assert_eq!(err.error_message.as_deref(), Some("boom"));
        assert_eq!(err.rows_affected, 0);
    }

    fn logged(query: &str, rows: u64, error: Option<&str>) -> ActivityLogItem {
        ActivityLogItem {
            id: query.into(),
            timestamp: "2026-01-01T00:00:00Z".into(),
            database_name: "Local".into(),
            query: query.into(),
            query_type: crate::sql::classify_sql(query).into(),
            execution_time_ms: 10,
            rows_affected: rows,
            status: if error.is_some() {
                HistoryStatus::Error
            } else {
                HistoryStatus::Success
            },
            error_message: error.map(str::to_string),
            user: "ann".into(),
        }
    }

    fn merged(items: Vec<ActivityLogItem>) -> Vec<(String, u64, u64)> {
        merge_insert_runs(items)
            .into_iter()
            .map(|item| (item.query, item.rows_affected, item.execution_time_ms))
            .collect()
    }

    #[test]
    fn a_run_of_inserts_into_one_table_is_one_history_entry() {
        let items = vec![
            logged("BEGIN", 0, None),
            logged("INSERT INTO \"a\".\"t\" (\"x\") VALUES\n('1')", 500, None),
            logged("INSERT INTO \"a\".\"t\" (\"x\") VALUES\n('2')", 500, None),
            logged("INSERT INTO \"a\".\"t\" (\"x\") VALUES\n('3')", 7, None),
            logged("COMMIT", 0, None),
        ];
        assert_eq!(
            merged(items),
            [
                ("BEGIN".to_string(), 0, 10),
                (
                    "INSERT INTO \"a\".\"t\" (\"x\") VALUES\n('1')".to_string(),
                    1007,
                    30
                ),
                ("COMMIT".to_string(), 0, 10),
            ]
        );
    }

    #[test]
    fn a_failed_insert_and_another_table_keep_their_own_entries() {
        let items = vec![
            logged("INSERT INTO [a (1)]]] (x) VALUES (1)", 1, None),
            logged("INSERT INTO [a (2)]]] (x) VALUES (1)", 1, None),
            logged("INSERT INTO `t` (x) VALUES (1)", 1, None),
            logged("INSERT INTO `t` (x) VALUES (2)", 0, Some("boom")),
            logged("UPDATE t SET x = 1", 1, None),
            logged("UPDATE t SET x = 2", 1, None),
            logged("INSERT INTO \"unfinished", 1, None),
            logged("INSERT INTO \"unfinished", 1, None),
        ];
        let count = items.len();
        assert_eq!(merged(items).len(), count);
    }
}
