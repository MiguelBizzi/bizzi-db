use std::collections::BTreeMap;
use std::sync::Arc;
use std::time::Instant;

use db_core::{
    ActivityLogItem, CollectionValidator, ConnectionProfile, DocValue, DocumentAdapter,
    DocumentCommandResult, DocumentExportFormat, DocumentExportRequest, DocumentOp,
    DocumentOpResult, DocumentPage, DocumentProblem, DocumentSession, FieldSample, FindRequest,
    HistoryQueryType, HistoryStatus, IndexDraft, Namespace, SqlRange, TableFilter,
};
use tauri::State;
use uuid::Uuid;

use crate::{document_adapter_for, document_session_for, map_err, AppState};

fn now() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

pub(crate) fn history_item_from_document(
    id: String,
    profile: &ConnectionProfile,
    result: &DocumentCommandResult,
    adapter: &dyn DocumentAdapter,
) -> ActivityLogItem {
    let rows = match (&result.documents, result.affected) {
        (Some(documents), _) => documents.len() as u64,
        (None, Some(affected)) => affected,
        (None, None) => 0,
    };
    ActivityLogItem {
        id,
        timestamp: result.timestamp.clone(),
        database_name: profile.name.clone(),
        query: result.command.clone(),
        query_type: adapter.classify(&result.command),
        execution_time_ms: result.execution_time_ms,
        rows_affected: rows,
        status: if result.error.is_some() {
            HistoryStatus::Error
        } else {
            HistoryStatus::Success
        },
        error_message: result.error.clone(),
        user: profile.user.clone(),
    }
}

/// `description` must never carry document bodies or field values: history is
/// stored in plain text.
fn mutation_history_item(
    profile: &ConnectionProfile,
    query_type: HistoryQueryType,
    description: String,
    rows_affected: u64,
    started: Instant,
) -> ActivityLogItem {
    ActivityLogItem {
        id: format!("log_{}", Uuid::new_v4()),
        timestamp: now(),
        database_name: profile.name.clone(),
        query: description,
        query_type,
        execution_time_ms: started.elapsed().as_millis() as u64,
        rows_affected,
        status: HistoryStatus::Success,
        error_message: None,
        user: profile.user.clone(),
    }
}

fn ns_label(ns: &Namespace) -> String {
    format!("{}.{}", ns.database, ns.collection)
}

/// Takes no document text, so a replacement body cannot reach history.
fn replace_description(ns: &Namespace) -> String {
    format!("replaceOne {} {{_id: …}}", ns_label(ns))
}

fn insert_many_description(ns: &Namespace, count: usize) -> String {
    format!("insertMany {} ({count})", ns_label(ns))
}

/// Never includes document text or ids' values, only counts.
fn op_description(ns: &Namespace, op: &DocumentOp) -> (HistoryQueryType, String) {
    match op {
        DocumentOp::Replace { .. } => (HistoryQueryType::Update, replace_description(ns)),
        DocumentOp::Delete { ids } => (
            HistoryQueryType::Delete,
            format!("deleteMany {} ({})", ns_label(ns), ids.len()),
        ),
        DocumentOp::DeleteAll => (
            HistoryQueryType::Delete,
            format!("deleteMany {} ({{}})", ns_label(ns)),
        ),
        DocumentOp::Drop => (HistoryQueryType::Ddl, format!("drop {}", ns_label(ns))),
        DocumentOp::InsertMany { documents, .. } => (
            HistoryQueryType::Insert,
            insert_many_description(ns, documents.len()),
        ),
    }
}

/// A failed op's server message can echo field values (duplicate key,
/// validation details), so history keeps only a fixed label; the IPC result
/// carries the full message.
fn op_history_item(
    profile: &ConnectionProfile,
    ns: &Namespace,
    op: &DocumentOp,
    result: &DocumentOpResult,
    started: Instant,
) -> ActivityLogItem {
    let (query_type, description) = op_description(ns, op);
    let mut item = mutation_history_item(
        profile,
        query_type,
        description,
        result.affected.unwrap_or(u64::from(result.ok)),
        started,
    );
    if !result.ok {
        item.status = HistoryStatus::Error;
        item.rows_affected = result.affected.unwrap_or(0);
        item.error_message = Some("Operation failed".to_string());
    }
    item
}

/// The batches of an import are one entry, with all of its documents.
fn apply_history(
    profile: &ConnectionProfile,
    ns: &Namespace,
    ops: &[DocumentOp],
    results: &[DocumentOpResult],
    started: Instant,
) -> Vec<ActivityLogItem> {
    let mut items: Vec<ActivityLogItem> = Vec::new();
    let mut run = 0;
    for (op, result) in ops.iter().zip(results) {
        let mut item = op_history_item(profile, ns, op, result, started);
        let inserted = match op {
            DocumentOp::InsertMany { documents, .. } if result.ok => documents.len(),
            _ => 0,
        };
        if run > 0 && inserted > 0 {
            if let Some(batch) = items.pop() {
                item.query = insert_many_description(ns, run + inserted);
                item.rows_affected += batch.rows_affected;
            }
        }
        run = if inserted > 0 { run + inserted } else { 0 };
        items.push(item);
    }
    items
}

fn insert_history(state: &AppState, item: &ActivityLogItem) -> Result<(), String> {
    state
        .storage
        .lock()
        .map_err(map_err)?
        .insert_history(item)
        .map_err(map_err)
}

fn profile_for(state: &AppState, id: &str) -> Result<ConnectionProfile, String> {
    state
        .storage
        .lock()
        .map_err(map_err)?
        .get_connection(id)
        .map_err(map_err)?
        .ok_or_else(|| "Connection not found".to_string())
}

async fn session_and_profile(
    state: &AppState,
    id: &str,
) -> Result<(Arc<dyn DocumentSession>, ConnectionProfile), String> {
    let profile = profile_for(state, id)?;
    Ok((document_session_for(state, id).await?, profile))
}

fn export_format(format: DocumentExportFormat) -> (&'static str, &'static str) {
    match format {
        DocumentExportFormat::JsonArray => ("JSON", "json"),
        DocumentExportFormat::Ndjson => ("NDJSON", "ndjson"),
        DocumentExportFormat::Csv => ("CSV", "csv"),
    }
}

#[tauri::command]
pub async fn documents_find(
    state: State<'_, AppState>,
    input: FindRequest,
) -> Result<DocumentPage, String> {
    let session = document_session_for(&state, &input.connection_id).await?;
    session.find(&input).await.map_err(map_err)
}

#[tauri::command]
pub async fn documents_sample_fields(
    state: State<'_, AppState>,
    connection_id: String,
    ns: Namespace,
    size: u32,
) -> Result<FieldSample, String> {
    let session = document_session_for(&state, &connection_id).await?;
    session.sample_fields(&ns, size).await.map_err(map_err)
}

#[tauri::command]
pub async fn documents_run(
    state: State<'_, AppState>,
    connection_id: String,
    database: String,
    text: String,
    page_size: i64,
    record_history: bool,
) -> Result<Vec<DocumentCommandResult>, String> {
    let (session, profile) = session_and_profile(&state, &connection_id).await?;
    let results = session
        .run(&database, &text, page_size)
        .await
        .map_err(map_err)?;
    if record_history {
        let adapter = document_adapter_for(profile.dialect)?;
        for result in &results {
            let item = history_item_from_document(
                format!("log_{}", Uuid::new_v4()),
                &profile,
                result,
                adapter,
            );
            insert_history(&state, &item)?;
        }
    }
    Ok(results)
}

#[tauri::command]
pub async fn documents_insert(
    state: State<'_, AppState>,
    connection_id: String,
    ns: Namespace,
    document: String,
) -> Result<DocValue, String> {
    let (session, profile) = session_and_profile(&state, &connection_id).await?;
    let started = Instant::now();
    let id = session.insert(&ns, &document).await.map_err(map_err)?;
    let item = mutation_history_item(
        &profile,
        HistoryQueryType::Insert,
        format!("insertOne {}", ns_label(&ns)),
        1,
        started,
    );
    insert_history(&state, &item)?;
    Ok(id)
}

#[tauri::command]
pub async fn documents_replace(
    state: State<'_, AppState>,
    connection_id: String,
    ns: Namespace,
    original: String,
    replacement: String,
) -> Result<(), String> {
    let (session, profile) = session_and_profile(&state, &connection_id).await?;
    let started = Instant::now();
    session
        .replace(&ns, &original, &replacement)
        .await
        .map_err(map_err)?;
    let item = mutation_history_item(
        &profile,
        HistoryQueryType::Update,
        replace_description(&ns),
        1,
        started,
    );
    insert_history(&state, &item)
}

#[tauri::command]
pub async fn documents_delete(
    state: State<'_, AppState>,
    connection_id: String,
    ns: Namespace,
    ids: Vec<String>,
) -> Result<u64, String> {
    let (session, profile) = session_and_profile(&state, &connection_id).await?;
    let started = Instant::now();
    let deleted = session.delete(&ns, &ids).await.map_err(map_err)?;
    let (query_type, description) = op_description(&ns, &DocumentOp::Delete { ids });
    let item = mutation_history_item(&profile, query_type, description, deleted, started);
    insert_history(&state, &item)?;
    Ok(deleted)
}

#[tauri::command]
pub async fn documents_apply(
    state: State<'_, AppState>,
    connection_id: String,
    ns: Namespace,
    ops: Vec<DocumentOp>,
) -> Result<Vec<DocumentOpResult>, String> {
    let (session, profile) = session_and_profile(&state, &connection_id).await?;
    let started = Instant::now();
    let results = session.apply(&ns, &ops).await.map_err(map_err)?;
    for item in apply_history(&profile, &ns, &ops, &results, started) {
        // The ops already ran, so a history failure must not hide their results.
        let _ = insert_history(&state, &item);
    }
    Ok(results)
}

fn check_documents(documents: &[String]) -> Vec<Option<DocumentProblem>> {
    documents
        .iter()
        .map(|text| db_mongo::values::document_problem(text))
        .collect()
}

#[tauri::command]
pub async fn documents_check(
    documents: Vec<String>,
) -> Result<Vec<Option<DocumentProblem>>, String> {
    tokio::task::spawn_blocking(move || check_documents(&documents))
        .await
        .map_err(map_err)
}

#[tauri::command]
pub fn document_value_parse(text: String) -> Result<DocValue, String> {
    db_mongo::values::parse_editable_value(&text)
        .map(|value| db_mongo::values::to_doc_value(&value))
}

#[tauri::command]
pub fn document_filter_text(
    filters: Vec<TableFilter>,
    filter_types: BTreeMap<String, Vec<String>>,
) -> Result<String, String> {
    db_mongo::filter_text(&filters, &filter_types)
}

#[tauri::command]
pub async fn documents_export(
    state: State<'_, AppState>,
    input: DocumentExportRequest,
) -> Result<Option<String>, String> {
    let session = document_session_for(&state, &input.connection_id).await?;
    let bytes = session.export(&input).await.map_err(map_err)?;
    let (label, extension) = export_format(input.format);
    crate::export::save_with_dialog(&input.file_name, label, extension, &bytes).await
}

#[tauri::command]
pub fn document_statement_ranges(
    state: State<'_, AppState>,
    connection_id: String,
    text: String,
) -> Result<Vec<SqlRange>, String> {
    let profile = profile_for(&state, &connection_id)?;
    Ok(document_adapter_for(profile.dialect)?.statement_ranges(&text))
}

#[tauri::command]
pub async fn collection_create(
    state: State<'_, AppState>,
    connection_id: String,
    ns: Namespace,
    validator: Option<CollectionValidator>,
) -> Result<(), String> {
    let (session, profile) = session_and_profile(&state, &connection_id).await?;
    let started = Instant::now();
    session
        .create_collection(&ns, validator.as_ref())
        .await
        .map_err(map_err)?;
    let item = mutation_history_item(
        &profile,
        HistoryQueryType::Ddl,
        format!("createCollection {}", ns_label(&ns)),
        0,
        started,
    );
    insert_history(&state, &item)
}

#[tauri::command]
pub async fn collection_set_validator(
    state: State<'_, AppState>,
    connection_id: String,
    ns: Namespace,
    validator: Option<CollectionValidator>,
) -> Result<(), String> {
    let (session, profile) = session_and_profile(&state, &connection_id).await?;
    let started = Instant::now();
    session
        .set_validator(&ns, validator.as_ref())
        .await
        .map_err(map_err)?;
    let item = mutation_history_item(
        &profile,
        HistoryQueryType::Ddl,
        format!("collMod {} validator", ns_label(&ns)),
        0,
        started,
    );
    insert_history(&state, &item)
}

#[tauri::command]
pub async fn collection_drop(
    state: State<'_, AppState>,
    connection_id: String,
    ns: Namespace,
) -> Result<(), String> {
    let (session, profile) = session_and_profile(&state, &connection_id).await?;
    let started = Instant::now();
    session.drop_collection(&ns).await.map_err(map_err)?;
    let item = mutation_history_item(
        &profile,
        HistoryQueryType::Ddl,
        format!("dropCollection {}", ns_label(&ns)),
        0,
        started,
    );
    insert_history(&state, &item)
}

#[tauri::command]
pub async fn collection_index_create(
    state: State<'_, AppState>,
    connection_id: String,
    ns: Namespace,
    draft: IndexDraft,
) -> Result<String, String> {
    let (session, profile) = session_and_profile(&state, &connection_id).await?;
    let started = Instant::now();
    let name = session.create_index(&ns, &draft).await.map_err(map_err)?;
    let item = mutation_history_item(
        &profile,
        HistoryQueryType::Ddl,
        format!("createIndex {} {}", ns_label(&ns), name),
        0,
        started,
    );
    insert_history(&state, &item)?;
    Ok(name)
}

#[tauri::command]
pub async fn collection_index_drop(
    state: State<'_, AppState>,
    connection_id: String,
    ns: Namespace,
    name: String,
) -> Result<(), String> {
    let (session, profile) = session_and_profile(&state, &connection_id).await?;
    let started = Instant::now();
    session.drop_index(&ns, &name).await.map_err(map_err)?;
    let item = mutation_history_item(
        &profile,
        HistoryQueryType::Ddl,
        format!("dropIndex {} {}", ns_label(&ns), name),
        0,
        started,
    );
    insert_history(&state, &item)
}

#[cfg(test)]
mod tests {
    use super::*;
    use db_core::{
        profile_from_save_input, DatabaseDialect, Environment, FilterOperator, SaveConnectionInput,
        SshAuthMethod, SslMode,
    };

    fn profile() -> ConnectionProfile {
        profile_from_save_input(
            SaveConnectionInput {
                id: Some("c1".into()),
                name: "Local Mongo".into(),
                dialect: DatabaseDialect::MongoDB,
                host: "127.0.0.1".into(),
                port: 27017,
                database: String::new(),
                user: "root".into(),
                password: String::new(),
                ssl_mode: SslMode::Disabled,
                pool_size: 4,
                environment: Environment::Development,
                folder_id: None,
                ssh_enabled: false,
                ssh_host: String::new(),
                ssh_port: 22,
                ssh_user: String::new(),
                ssh_auth: SshAuthMethod::Password,
                ssh_password: String::new(),
                ssh_key_path: None,
                ssh_passphrase: String::new(),
                params: Default::default(),
            },
            "c1".into(),
        )
    }

    fn result(command: &str) -> DocumentCommandResult {
        DocumentCommandResult {
            id: "r1".into(),
            command: command.into(),
            timestamp: "2026-01-01T00:00:00.000Z".into(),
            execution_time_ms: 7,
            documents: None,
            value: None,
            affected: None,
            error: None,
            error_info: None,
        }
    }

    #[test]
    fn history_item_from_document_uses_classifier() {
        let adapter = document_adapter_for(DatabaseDialect::MongoDB).unwrap();
        let profile = profile();

        let mut find = result("db.users.find({})");
        find.documents = Some(vec![DocValue::Null, DocValue::Null]);
        let item = history_item_from_document("a".into(), &profile, &find, adapter);
        assert_eq!(item.query_type, HistoryQueryType::Select);
        assert_eq!(item.rows_affected, 2);
        assert_eq!(item.query, "db.users.find({})");
        assert_eq!(item.database_name, "Local Mongo");
        assert_eq!(item.user, "root");
        assert_eq!(item.status, HistoryStatus::Success);

        let mut delete = result("db.users.deleteMany({})");
        delete.affected = Some(5);
        let item = history_item_from_document("b".into(), &profile, &delete, adapter);
        assert_eq!(item.query_type, HistoryQueryType::Delete);
        assert_eq!(item.rows_affected, 5);

        let mut failed = result("db.users.find({");
        failed.error = Some("boom".into());
        let item = history_item_from_document("c".into(), &profile, &failed, adapter);
        assert_eq!(item.status, HistoryStatus::Error);
        assert_eq!(item.error_message.as_deref(), Some("boom"));
        assert_eq!(item.rows_affected, 0);
    }

    #[test]
    fn history_omits_document_body() {
        let ns = Namespace {
            database: "shop".into(),
            collection: "users".into(),
        };
        let replacement = r#"{"_id": 1, "password": "hunter2"}"#;
        let description = replace_description(&ns);
        assert_eq!(description, "replaceOne shop.users {_id: …}");
        assert!(!description.contains("hunter2"));
        assert!(!description.contains(replacement));
    }

    #[test]
    fn op_descriptions_carry_counts_never_bodies() {
        let ns = Namespace {
            database: "shop".into(),
            collection: "users".into(),
        };
        let replace = DocumentOp::Replace {
            original: r#"{"_id": 1, "password": "hunter2"}"#.into(),
            replacement: r#"{"password": "hunter3"}"#.into(),
        };
        assert_eq!(
            op_description(&ns, &replace),
            (
                HistoryQueryType::Update,
                "replaceOne shop.users {_id: …}".to_string()
            )
        );
        let delete = DocumentOp::Delete {
            ids: vec!["1".into(), "2".into(), "3".into()],
        };
        assert_eq!(
            op_description(&ns, &delete),
            (
                HistoryQueryType::Delete,
                "deleteMany shop.users (3)".to_string()
            )
        );
        assert_eq!(
            op_description(&ns, &DocumentOp::DeleteAll).1,
            "deleteMany shop.users ({})"
        );
        assert_eq!(
            op_description(&ns, &DocumentOp::Drop),
            (HistoryQueryType::Ddl, "drop shop.users".to_string())
        );
    }

    #[test]
    fn insert_many_description_has_only_the_count() {
        let ns = Namespace {
            database: "shop".into(),
            collection: "users".into(),
        };
        let op = DocumentOp::InsertMany {
            documents: vec![r#"{"password": "hunter2"}"#.into(); 1000],
            first_id: Some("65a000000000000000000001".into()),
        };
        assert_eq!(
            op_description(&ns, &op),
            (
                HistoryQueryType::Insert,
                "insertMany shop.users (1000)".to_string()
            )
        );
        let failed = DocumentOpResult {
            ok: false,
            affected: Some(499),
            error: Some("E11000 dup key: { email: \"ada@example.com\" }".into()),
        };
        let item = op_history_item(&profile(), &ns, &op, &failed, Instant::now());
        assert_eq!(item.status, HistoryStatus::Error);
        assert_eq!(item.rows_affected, 499);
        assert_eq!(item.error_message.as_deref(), Some("Operation failed"));
    }

    #[test]
    fn a_run_of_inserted_batches_is_one_history_entry() {
        let ns = Namespace {
            database: "shop".into(),
            collection: "users".into(),
        };
        let insert = |count: usize| DocumentOp::InsertMany {
            documents: vec!["{}".into(); count],
            first_id: None,
        };
        let done = |affected: u64| DocumentOpResult {
            ok: true,
            affected: Some(affected),
            error: None,
        };
        let failed = DocumentOpResult {
            ok: false,
            affected: Some(3),
            error: Some("boom".into()),
        };
        let ops = [
            DocumentOp::DeleteAll,
            insert(1000),
            insert(1000),
            insert(500),
            insert(9),
        ];
        let results = [done(4), done(1000), done(1000), done(500), failed];
        let items = apply_history(&profile(), &ns, &ops, &results, Instant::now());
        let seen: Vec<_> = items
            .iter()
            .map(|item| (item.query.as_str(), item.rows_affected, item.status))
            .collect();
        assert_eq!(
            seen,
            [
                ("deleteMany shop.users ({})", 4, HistoryStatus::Success),
                ("insertMany shop.users (2500)", 2500, HistoryStatus::Success),
                ("insertMany shop.users (9)", 3, HistoryStatus::Error),
            ]
        );
    }

    #[test]
    fn check_reports_each_document_on_its_own() {
        let problems = check_documents(&[
            r#"{"_id": {"$oid": "65a000000000000000000001"}}"#.into(),
            "{\n  \"n\": 1,\n  \"_id\": {\"$oid\": \"nope\"}\n}".into(),
            "[1]".into(),
        ]);
        assert_eq!(problems.len(), 3);
        assert_eq!(problems[0], None);
        let bad_id = problems[1].as_ref().unwrap();
        assert_eq!(bad_id.line, Some(3));
        assert!(!bad_id.message.contains("at line"), "{}", bad_id.message);
        assert_eq!(problems[2].as_ref().unwrap().line, None);
    }

    #[test]
    fn failed_op_history_omits_the_server_message() {
        let ns = Namespace {
            database: "shop".into(),
            collection: "users".into(),
        };
        let failed = DocumentOpResult {
            ok: false,
            affected: None,
            error: Some(
                "E11000 duplicate key error collection: shop.users index: email_1 dup key: { email: \"ada@example.com\" }"
                    .into(),
            ),
        };
        let item = op_history_item(
            &profile(),
            &ns,
            &DocumentOp::Delete {
                ids: vec!["1".into()],
            },
            &failed,
            Instant::now(),
        );
        assert_eq!(item.status, HistoryStatus::Error);
        assert_eq!(item.rows_affected, 0);
        let message = item.error_message.unwrap();
        assert!(!message.contains("ada@example.com"));
        assert!(!item.query.contains("ada@example.com"));
    }

    #[test]
    fn value_parse_reads_editable_text_and_reports_errors() {
        assert_eq!(
            document_value_parse(r#"{"n": NumberLong("5")}"#.into()).unwrap(),
            DocValue::Object {
                entries: vec![("n".into(), DocValue::Int64 { v: "5".into() })]
            }
        );
        assert_eq!(
            document_value_parse(r#"{"$oid": "65a000000000000000000001"}"#.into()).unwrap(),
            DocValue::ObjectId {
                v: "65a000000000000000000001".into()
            }
        );
        assert!(document_value_parse("{".into()).is_err());
    }

    #[test]
    fn filter_text_renders_grid_clauses_as_a_query() {
        let filters = vec![TableFilter {
            column: "age".into(),
            operator: FilterOperator::Gt,
            value: "30".into(),
        }];
        let types = BTreeMap::from([("age".to_string(), vec!["int".to_string()])]);
        assert_eq!(
            document_filter_text(filters, types).unwrap(),
            "{\n  \"age\": {\n    \"$gt\": 30\n  }\n}"
        );
        let missing_field = vec![TableFilter {
            column: String::new(),
            operator: FilterOperator::Eq,
            value: "1".into(),
        }];
        assert!(document_filter_text(missing_field, BTreeMap::new()).is_err());
    }

    #[test]
    fn export_formats_map_to_label_and_extension() {
        assert_eq!(
            export_format(DocumentExportFormat::JsonArray),
            ("JSON", "json")
        );
        assert_eq!(
            export_format(DocumentExportFormat::Ndjson),
            ("NDJSON", "ndjson")
        );
        assert_eq!(export_format(DocumentExportFormat::Csv), ("CSV", "csv"));
    }
}
