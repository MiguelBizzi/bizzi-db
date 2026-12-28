use db_core::conformance::{assert_document_session, DocumentSeed};
use db_core::{
    CollectionKind, CollectionSchema, CollectionValidator, ConnectConfig, DatabaseDialect,
    DatabaseSchema, DocValue, DocumentAdapter, DocumentExportFormat, DocumentExportRequest,
    DocumentOp, DocumentSession, ExtJsonMode, FilterOperator, FindRequest, IndexDraft, Namespace,
    Paradigm, QueryErrorCategory, SslMode, TableFilter, ValidatorKind,
};
use db_mongo::values::format_editable;
use db_mongo::{client_options, query_error, MongoAdapter};
use futures_util::TryStreamExt;
use mongodb::bson::oid::ObjectId;
use mongodb::bson::{doc, DateTime, Decimal128, Document};
use mongodb::Client;

fn config(user: &str, password: &str, database: &str) -> ConnectConfig {
    let port = std::env::var("TEST_MONGO_PORT")
        .ok()
        .and_then(|value| value.parse().ok())
        .unwrap_or(27018);
    ConnectConfig {
        dialect: DatabaseDialect::MongoDB,
        host: std::env::var("TEST_MONGO_HOST").unwrap_or_else(|_| "127.0.0.1".into()),
        port,
        database: database.into(),
        user: user.into(),
        password: password.into(),
        ssl_mode: SslMode::Disabled,
        pool_size: 2,
        params: [("authSource".to_string(), "admin".to_string())].into(),
    }
}

fn root(database: &str) -> ConnectConfig {
    config(
        &std::env::var("TEST_MONGO_USER").unwrap_or_else(|_| "root".into()),
        &std::env::var("TEST_MONGO_PASSWORD").unwrap_or_else(|_| "mongo".into()),
        database,
    )
}

fn reader() -> ConnectConfig {
    config("reader", "reader", "")
}

async fn connect(cfg: &ConnectConfig) -> Box<dyn DocumentSession> {
    MongoAdapter
        .connect(cfg)
        .await
        .expect("connect to local MongoDB (docker compose up -d --wait mongo)")
}

fn find<'a>(schema: &'a DatabaseSchema, database: &str, name: &str) -> &'a CollectionSchema {
    schema
        .collections
        .iter()
        .find(|c| c.database == database && c.name == name)
        .unwrap_or_else(|| panic!("{database}.{name} not listed"))
}

#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn conformance() {
    // A private copy: the conformance insert and fingerprint would otherwise
    // race the tests below that count shop.users or create scratch collections.
    let _scratch = SCRATCH.read().await;
    let client = raw_client();
    let copy = client
        .database("conformance")
        .collection::<Document>("users");
    copy.drop().await.unwrap();
    let users: Vec<Document> = client
        .database("shop")
        .collection::<Document>("users")
        .find(doc! {})
        .await
        .unwrap()
        .try_collect()
        .await
        .unwrap();
    copy.insert_many(users).await.unwrap();

    let session = connect(&root("conformance")).await;
    assert_document_session(
        session.as_ref(),
        &DocumentSeed {
            database: "conformance",
            collection: "users",
            text_field: "name",
            text_like: "LOVELACE",
            min_documents: 20,
            bad_filter: "{ $nope: 1 }",
        },
    )
    .await
    .expect("conformance");
    client.database("conformance").drop().await.unwrap();
}

#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn test_connection_reports_the_version() {
    let (_, version) = MongoAdapter
        .test_connection(&root(""))
        .await
        .expect("test connection");
    assert!(version.starts_with("8."), "{version}");
}

#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn introspect_survives_a_view_and_an_unreadable_count() {
    let _exclusive = SCRATCH.write().await;
    let schema = connect(&root(""))
        .await
        .introspect()
        .await
        .expect("introspect");
    assert_eq!(schema.paradigm, Paradigm::Document);
    assert!(schema.tables.is_empty());
    assert!(schema.routines.is_empty());
    assert!(schema.server_version_num.unwrap_or(0) >= 80_000);

    let view = find(&schema, "shop", "active_users");
    assert_eq!(view.kind, CollectionKind::View);
    assert_eq!(view.view_on.as_deref(), Some("users"));
    assert_eq!(view.document_count, None);
    assert!(view.indexes.is_empty());

    let metrics = find(&schema, "analytics", "metrics");
    assert_eq!(metrics.kind, CollectionKind::Timeseries);

    let users = find(&schema, "shop", "users");
    assert_eq!(users.kind, CollectionKind::Collection);
    assert!(users.document_count.unwrap_or(0) >= 20);
    assert!(users.size_mb.is_some());
    let email = users.indexes.iter().find(|i| i.name == "email_1").unwrap();
    assert!(email.unique);
    assert!(email.partial_filter.is_some());

    let events = find(&schema, "shop", "events");
    assert!(events.capped);
    let at = events.indexes.iter().find(|i| i.name == "at_1").unwrap();
    assert_eq!(at.ttl_seconds, Some(3600));

    let orders = find(&schema, "shop", "orders");
    let compound = orders
        .indexes
        .iter()
        .find(|i| i.name == "userId_1_createdAt_-1")
        .unwrap();
    assert_eq!(
        compound.keys,
        vec![
            ("userId".to_string(), "1".to_string()),
            ("createdAt".to_string(), "-1".to_string())
        ]
    );
    assert!(orders
        .indexes
        .iter()
        .any(|i| i.name == "status_1" && i.hidden));

    assert!(schema
        .collections
        .iter()
        .all(|c| !c.name.starts_with("system.")));
    assert!(schema
        .collections
        .iter()
        .all(|c| !["admin", "local", "config"].contains(&c.database.as_str())));
}

#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn lists_only_profile_database_when_set() {
    let schema = connect(&root("analytics"))
        .await
        .introspect()
        .await
        .expect("introspect");
    assert!(!schema.collections.is_empty());
    assert!(schema.collections.iter().all(|c| c.database == "analytics"));
    find(&schema, "analytics", "metrics");
}

#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn wrong_password_is_permission() {
    let cfg = config("root", "wrong", "");
    assert!(MongoAdapter.connect(&cfg).await.is_err());

    let client = Client::with_options(client_options(&cfg, None).unwrap()).unwrap();
    let err = client
        .database("admin")
        .run_command(doc! { "ping": 1 })
        .await
        .expect_err("wrong password must fail");
    assert_eq!(query_error(&err).category, QueryErrorCategory::Permission);
}

#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn introspect_works_without_list_databases() {
    let schema = connect(&reader())
        .await
        .introspect()
        .await
        .expect("introspect as reader");
    for name in ["users", "orders", "events", "odd_keys", "active_users"] {
        find(&schema, "shop", name);
    }
    assert!(schema.collections.iter().all(|c| c.database != "analytics"));
}

#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn reader_sees_unknown_counts_not_errors() {
    let cfg = reader();
    let schema = connect(&cfg).await.introspect().await.expect("introspect");
    let client = Client::with_options(client_options(&cfg, None).unwrap()).unwrap();
    for collection in &schema.collections {
        let stats = client
            .database(&collection.database)
            .collection::<Document>(&collection.name)
            .aggregate(vec![
                doc! { "$collStats": { "count": {}, "storageStats": {} } },
            ])
            .await;
        let refused = match stats {
            Ok(cursor) => cursor.try_collect::<Vec<_>>().await.is_err(),
            Err(_) => true,
        };
        if refused || collection.kind != CollectionKind::Collection {
            assert_eq!(collection.document_count, None, "{}", collection.id);
        } else {
            assert!(collection.document_count.is_some(), "{}", collection.id);
        }
    }
}

#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn introspect_survives_refused_stats_and_indexes() {
    let session = connect(&config("limited", "limited", "")).await;
    let schema = session.introspect().await.expect("introspect as limited");
    let users = find(&schema, "shop", "users");
    assert_eq!(users.kind, CollectionKind::Collection);
    assert_eq!(users.document_count, None);
    assert_eq!(users.size_mb, None);
    assert!(users.indexes.is_empty());
    assert!(schema.collections.iter().all(|c| c.database == "shop"));

    let first = session.schema_fingerprint().await.expect("fingerprint");
    let second = session.schema_fingerprint().await.expect("fingerprint");
    assert_eq!(first, second);
}

/// Tests that create or drop scratch collections hold this shared; a test
/// that introspects every database holds it exclusively, so scratch
/// collections appearing or vanishing meanwhile do not change what it lists.
static SCRATCH: tokio::sync::RwLock<()> = tokio::sync::RwLock::const_new(());

const SCRATCH_DB: &str = "t9_scratch";
const ADA: &str = "65a000000000000000000001";

fn raw_client() -> Client {
    Client::with_options(client_options(&root(""), None).unwrap()).unwrap()
}

fn ns(database: &str, collection: &str) -> Namespace {
    Namespace {
        database: database.into(),
        collection: collection.into(),
    }
}

fn find_request(ns: Namespace, filter: &str) -> FindRequest {
    FindRequest {
        connection_id: String::new(),
        ns,
        filter: filter.into(),
        projection: String::new(),
        sort: "{ _id: 1 }".into(),
        limit: 50,
        skip: 0,
        filters: vec![],
        filter_types: Default::default(),
    }
}

#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn find_with_filter_clauses() {
    let session = connect(&root("shop")).await;
    let ns = Namespace {
        database: "shop".into(),
        collection: "users".into(),
    };
    let mut req = find_request(ns.clone(), "{{");
    req.filters = vec![TableFilter {
        column: "age".into(),
        operator: FilterOperator::Gt,
        value: "30".into(),
    }];
    req.filter_types = [(
        "age".to_string(),
        vec!["int".to_string(), "string".to_string()],
    )]
    .into();
    let page = session.find(&req).await.unwrap();
    assert!(page.error.is_none(), "{:?}", page.error);
    assert!(!page.documents.is_empty());
    for document in &page.documents {
        let above = match entry(document, "age") {
            DocValue::Int32 { v } => v.parse::<i32>().unwrap() > 30,
            // MongoDB compares a string age with "30" as text.
            DocValue::String { v } => v.as_str() > "30",
            _ => false,
        };
        assert!(above, "{document:?}");
    }
    let everyone = session.find(&find_request(ns.clone(), "")).await.unwrap();
    assert!(page.total.expect("total") < everyone.total.expect("total"));

    let mut req = find_request(ns.clone(), "");
    req.filters = vec![TableFilter {
        column: "age".into(),
        operator: FilterOperator::Like,
        value: "3".into(),
    }];
    req.filter_types = [("age".to_string(), vec!["int".to_string()])].into();
    let page = session.find(&req).await.unwrap();
    assert!(page.error.is_none(), "{:?}", page.error);
    assert!(!page.documents.is_empty(), "int ages containing 3 match");

    let mut req = find_request(ns, "");
    req.filters = vec![TableFilter {
        column: "email".into(),
        operator: FilterOperator::IsNull,
        value: String::new(),
    }];
    let page = session.find(&req).await.unwrap();
    assert!(page.error.is_none(), "{:?}", page.error);
    assert!(
        page.total.unwrap_or(0) >= 1,
        "the user without an email matches"
    );
}

/// The regex LIKE produced before leading and trailing `%` dropped their
/// anchors, kept here as the reference the shorter form must agree with.
fn anchored_like(pattern: &str) -> String {
    let lit = |out: &mut String, c: char| {
        if "\\.+*?()|[]{}^$#-&~".contains(c) {
            out.push('\\');
        }
        out.push(c);
    };
    let mut out = String::from("^");
    if pattern.contains(['%', '_']) {
        let mut chars = pattern.chars();
        while let Some(c) = chars.next() {
            match c {
                '%' => out.push_str(".*"),
                '_' => out.push('.'),
                '\\' => lit(&mut out, chars.next().unwrap_or('\\')),
                c => lit(&mut out, c),
            }
        }
    } else {
        out.push_str(".*");
        pattern.chars().for_each(|c| lit(&mut out, c));
        out.push_str(".*");
    }
    out.push('$');
    out
}

#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn like_matches_what_the_anchored_regex_matched() {
    let _scratch = SCRATCH.read().await;
    let session = connect(&root("")).await;
    let target = ns(SCRATCH_DB, "like_shapes");
    drop_scratch(&target.collection).await;
    let values = [
        "",
        "a",
        "Ada",
        "ada lovelace",
        "x\nAda\ny",
        "Ada\n",
        "\n",
        "a\nb",
        "50%",
        "50% off",
        "ab",
        "aXb",
    ];
    let coll = raw_client()
        .database(SCRATCH_DB)
        .collection::<Document>(&target.collection);
    coll.insert_many(
        values
            .iter()
            .enumerate()
            .map(|(i, v)| doc! { "_id": i as i32, "v": *v }),
    )
    .await
    .unwrap();
    let patterns = [
        "Ada", "%", "%%", "Ada%", "%Ada", "%Ada%", "%%Ada%%", "a%%b", "a%b", "a_b", "%_", "_%",
        "_", "50\\%%", "%\\%", "a\nb", "%\n",
    ];
    for pattern in patterns {
        for (operator, options) in [(FilterOperator::Like, "s"), (FilterOperator::ILike, "is")] {
            let mut req = find_request(target.clone(), "");
            req.filters = vec![TableFilter {
                column: "v".into(),
                operator,
                value: pattern.into(),
            }];
            req.filter_types = [("v".to_string(), vec!["string".to_string()])].into();
            let page = session.find(&req).await.unwrap();
            assert!(page.error.is_none(), "{pattern}: {:?}", page.error);
            let got: Vec<String> = page.documents.iter().map(format_editable).collect();
            let expected: Vec<String> = coll
                .find(doc! { "v": { "$regex": anchored_like(pattern), "$options": options } })
                .sort(doc! { "_id": 1 })
                .await
                .unwrap()
                .try_collect::<Vec<Document>>()
                .await
                .unwrap()
                .into_iter()
                .map(|d| {
                    format_editable(&db_mongo::values::to_doc_value(
                        &mongodb::bson::Bson::Document(d),
                    ))
                })
                .collect();
            assert_eq!(got, expected, "{pattern} ({options})");
        }
    }
    drop_scratch(&target.collection).await;
}

/// `%` and `%%` become the empty regex. Over values of every BSON shape, and
/// on both the plain and the stringified branch, it must match what `^.*$` did.
#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn like_of_only_percent_matches_what_the_anchored_regex_matched() {
    use mongodb::bson::{Bson, DateTime};
    let _scratch = SCRATCH.read().await;
    let session = connect(&root("")).await;
    let target = ns(SCRATCH_DB, "like_mixed");
    drop_scratch(&target.collection).await;
    let values: Vec<Option<Bson>> = vec![
        Some(Bson::String(String::new())),
        Some(Bson::String("a".into())),
        Some(Bson::String("x\ny".into())),
        Some(Bson::Int32(3)),
        Some(Bson::Int64(1 << 40)),
        Some(Bson::Double(2.5)),
        Some(Bson::ObjectId(
            ObjectId::parse_str("65a1b2c3d4e5f60718293a4b").unwrap(),
        )),
        Some(Bson::DateTime(DateTime::from_millis(1_700_000_000_000))),
        Some(Bson::Boolean(true)),
        Some(Bson::Null),
        None,
        Some(Bson::Document(doc! { "a": "x" })),
        Some(Bson::Array(vec![Bson::String("a".into()), Bson::Int32(1)])),
        Some(Bson::Array(vec![Bson::Int32(1)])),
        Some(Bson::Array(vec![])),
    ];
    let coll = raw_client()
        .database(SCRATCH_DB)
        .collection::<Document>(&target.collection);
    coll.insert_many(values.into_iter().enumerate().map(|(i, v)| {
        let mut d = doc! { "_id": i as i32 };
        if let Some(v) = v {
            d.insert("v", v);
        }
        d
    }))
    .await
    .unwrap();
    let scalar = [
        "int", "long", "double", "decimal", "objectId", "date", "bool",
    ];
    for pattern in ["%", "%%"] {
        for (operator, options) in [(FilterOperator::Like, "s"), (FilterOperator::ILike, "is")] {
            for typing in [vec![], vec!["int", "string"], vec!["string"]] {
                let mut req = find_request(target.clone(), "");
                req.filters = vec![TableFilter {
                    column: "v".into(),
                    operator,
                    value: pattern.into(),
                }];
                if !typing.is_empty() {
                    req.filter_types = [(
                        "v".to_string(),
                        typing.iter().map(|s| s.to_string()).collect(),
                    )]
                    .into();
                }
                let page = session.find(&req).await.unwrap();
                assert!(
                    page.error.is_none(),
                    "{pattern} {typing:?}: {:?}",
                    page.error
                );
                let got: Vec<String> = page.documents.iter().map(format_editable).collect();
                let anchored = anchored_like(pattern);
                let plain = doc! { "v": { "$regex": anchored.clone(), "$options": options } };
                let reference = if typing == ["string"] {
                    plain
                } else {
                    doc! { "$or": [plain, { "$expr": { "$regexMatch": {
                        "input": { "$cond": [
                            { "$in": [{ "$type": "$v" }, scalar.to_vec()] },
                            { "$toString": "$v" },
                            Bson::Null,
                        ] },
                        "regex": anchored,
                        "options": options,
                    } } }] }
                };
                let expected: Vec<String> = coll
                    .find(reference)
                    .sort(doc! { "_id": 1 })
                    .await
                    .unwrap()
                    .try_collect::<Vec<Document>>()
                    .await
                    .unwrap()
                    .into_iter()
                    .map(|d| format_editable(&db_mongo::values::to_doc_value(&Bson::Document(d))))
                    .collect();
                assert!(!expected.is_empty(), "{pattern} {typing:?}");
                assert_eq!(got, expected, "{pattern} ({options}) {typing:?}");
            }
        }
    }
    drop_scratch(&target.collection).await;
}

/// Copies seed documents into a fresh scratch collection so tests that edit
/// documents never touch the seed and can run again.
async fn scratch_copy(collection: &str, from: (&str, &str), filter: Document) -> Namespace {
    let client = raw_client();
    let target = client
        .database(SCRATCH_DB)
        .collection::<Document>(collection);
    target.drop().await.unwrap();
    let docs: Vec<Document> = client
        .database(from.0)
        .collection::<Document>(from.1)
        .find(filter)
        .await
        .unwrap()
        .try_collect()
        .await
        .unwrap();
    assert!(!docs.is_empty());
    target.insert_many(docs).await.unwrap();
    ns(SCRATCH_DB, collection)
}

async fn drop_scratch(collection: &str) {
    raw_client()
        .database(SCRATCH_DB)
        .collection::<Document>(collection)
        .drop()
        .await
        .unwrap();
}

async fn load_one(session: &dyn DocumentSession, ns: &Namespace) -> DocValue {
    let page = session
        .find(&find_request(ns.clone(), ""))
        .await
        .expect("find");
    assert_eq!(page.error, None);
    assert_eq!(page.documents.len(), 1);
    page.documents.into_iter().next().unwrap()
}

fn entry<'a>(value: &'a DocValue, key: &str) -> &'a DocValue {
    let DocValue::Object { entries } = value else {
        panic!("not an object: {value:?}");
    };
    &entries
        .iter()
        .find(|(k, _)| k == key)
        .unwrap_or_else(|| panic!("{key} missing"))
        .1
}

fn keys(value: &DocValue) -> Vec<&str> {
    let DocValue::Object { entries } = value else {
        panic!("not an object: {value:?}");
    };
    entries.iter().map(|(k, _)| k.as_str()).collect()
}

#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn find_filters_with_shell_syntax() {
    let session = connect(&root("")).await;
    let mut req = find_request(
        ns("shop", "users"),
        r#"{ credits: { $gte: NumberLong(20000) }, createdAt: { $gte: ISODate("2024-01-01T00:00:00Z") } }"#,
    );
    req.projection = "{ name: 1, credits: 1 }".into();
    req.sort = "{ credits: 1 }".into();
    let page = session.find(&req).await.expect("find");
    assert_eq!(page.error, None);
    assert_eq!(page.documents.len(), 4);
    assert_eq!(page.total, Some(4));
    let first = &page.documents[0];
    assert_eq!(keys(first), ["_id", "name", "credits"]);
    assert_eq!(
        entry(first, "credits"),
        &DocValue::Int64 { v: "20000".into() }
    );

    req.limit = 0;
    req.filter = String::new();
    let page = session.find(&req).await.expect("find");
    assert_eq!(page.documents.len(), 1, "limit is clamped to at least 1");
    assert_eq!(page.total, Some(24));

    let view = session
        .find(&find_request(ns("shop", "active_users"), ""))
        .await
        .expect("find view");
    assert_eq!(view.error, None);
    assert_eq!(view.total, Some(view.documents.len() as u64));
}

#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn find_bad_filter_reports_syntax() {
    let session = connect(&root("")).await;
    let page = session
        .find(&find_request(ns("shop", "users"), "{\n  name: ]\n}"))
        .await
        .expect("a parse error is a page, not Err");
    assert!(page.documents.is_empty());
    assert!(page.error.is_some());
    let info = page.error_info.expect("error info");
    assert_eq!(info.category, QueryErrorCategory::Syntax);
    assert_eq!(info.position.expect("position").line, 2);

    let mut req = find_request(ns("shop", "users"), "");
    req.sort = "[1]".into();
    let page = session.find(&req).await.expect("find");
    assert_eq!(
        page.error_info.map(|e| e.category),
        Some(QueryErrorCategory::Syntax)
    );
}

#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn insert_then_delete_round_trip() {
    let _scratch = SCRATCH.read().await;
    let session = connect(&root("")).await;
    let target = ns(SCRATCH_DB, "insert_delete");
    drop_scratch(&target.collection).await;

    let id = session
        .insert(&target, r#"{ name: "tmp", n: NumberLong(5) }"#)
        .await
        .expect("insert");
    let DocValue::ObjectId { v } = &id else {
        panic!("expected an ObjectId, got {id:?}");
    };
    let explicit = session
        .insert(&target, r#"{ "_id": 42, "name": "explicit" }"#)
        .await
        .expect("insert with _id");
    assert_eq!(explicit, DocValue::Int32 { v: "42".into() });
    let dup = session
        .insert(&target, r#"{ "_id": 42 }"#)
        .await
        .expect_err("duplicate _id");
    assert!(dup.to_string().contains("duplicate key"), "{dup}");

    let found = session
        .find(&find_request(
            target.clone(),
            &format!("{{ _id: ObjectId(\"{v}\") }}"),
        ))
        .await
        .expect("find");
    assert_eq!(
        entry(&found.documents[0], "n"),
        &DocValue::Int64 { v: "5".into() }
    );

    let deleted = session
        .delete(
            &target,
            &[format!("{{ \"$oid\": \"{v}\" }}"), "42".into(), "43".into()],
        )
        .await
        .expect("delete");
    assert_eq!(deleted, 2);
    let rest = session
        .find(&find_request(target.clone(), ""))
        .await
        .expect("find");
    assert!(rest.documents.is_empty());
    assert!(session.insert(&target, "[1]").await.is_err());
    drop_scratch(&target.collection).await;
}

// The Insert Document as JSON editor sends the shell text the clone template writes.
#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn insert_reads_shell_notation_and_reports_where_it_fails() {
    let _scratch = SCRATCH.read().await;
    let session = connect(&root("")).await;
    let target = ns(SCRATCH_DB, "insert_shell");
    drop_scratch(&target.collection).await;

    session
        .insert(
            &target,
            "{\n  \"owner\": ObjectId(\"64b7f1f77bcf86cd79943901\"),\n  \"seen\": ISODate(\"2024-01-31T12:00:00Z\"),\n  \"n\": NumberLong(\"7\")\n}",
        )
        .await
        .expect("insert");
    let found = session
        .find(&find_request(
            target.clone(),
            "{ owner: ObjectId(\"64b7f1f77bcf86cd79943901\") }",
        ))
        .await
        .expect("find");
    assert_eq!(found.documents.len(), 1);
    assert!(matches!(
        entry(&found.documents[0], "seen"),
        DocValue::Date { .. }
    ));
    assert_eq!(
        entry(&found.documents[0], "n"),
        &DocValue::Int64 { v: "7".into() }
    );

    let err = session
        .insert(&target, "{\n  \"a\": 1,\n  \"b\": \n}")
        .await
        .expect_err("incomplete document");
    assert!(err.to_string().contains("line 4, column 1"), "{err}");
    drop_scratch(&target.collection).await;
}

#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn replace_keeps_untouched_field_types() {
    let _scratch = SCRATCH.read().await;
    let session = connect(&root("")).await;
    let target = scratch_copy(
        "replace_types",
        ("shop", "users"),
        doc! { "_id": ObjectId::parse_str(ADA).unwrap() },
    )
    .await;
    let loaded = load_one(session.as_ref(), &target).await;
    let original = format_editable(&loaded);
    let edited = original.replacen("\"Ada Lovelace\"", "\"Ada King\"", 1);
    assert_ne!(original, edited);
    session
        .replace(&target, &original, &edited)
        .await
        .expect("replace");

    let reloaded = load_one(session.as_ref(), &target).await;
    assert_eq!(
        entry(&reloaded, "name"),
        &DocValue::String {
            v: "Ada King".into()
        }
    );
    assert!(matches!(
        entry(&reloaded, "credits"),
        DocValue::Int64 { .. }
    ));
    assert!(matches!(
        entry(&reloaded, "balance"),
        DocValue::Decimal128 { .. }
    ));
    assert!(matches!(
        entry(&reloaded, "createdAt"),
        DocValue::Date { .. }
    ));
    assert_eq!(keys(&reloaded), keys(&loaded));

    let without_id = format_editable(&reloaded)
        .replacen(&format!("\"_id\": {{\"$oid\": \"{ADA}\"}},"), "", 1)
        .replacen("\"Ada King\"", "\"Ada Byron\"", 1);
    assert!(!without_id.contains("_id"));
    session
        .replace(&target, &format_editable(&reloaded), &without_id)
        .await
        .expect("a replacement without _id keeps the original _id");
    let again = load_one(session.as_ref(), &target).await;
    assert_eq!(keys(&again)[0], "_id");
    assert_eq!(entry(&again, "_id"), entry(&reloaded, "_id"));

    let moved = format_editable(&again).replacen(ADA, "65a0000000000000000000ff", 1);
    let err = session
        .replace(&target, &format_editable(&again), &moved)
        .await
        .expect_err("changed _id");
    assert_eq!(
        err.to_string(),
        "_id cannot be changed. Insert a copy and delete the original instead."
    );
    drop_scratch(&target.collection).await;
}

async fn assert_stale_replace_refused(collection: &str, update: &str) {
    let _scratch = SCRATCH.read().await;
    let session = connect(&root("")).await;
    let target = scratch_copy(
        collection,
        ("shop", "users"),
        doc! { "_id": ObjectId::parse_str(ADA).unwrap() },
    )
    .await;
    let loaded = load_one(session.as_ref(), &target).await;
    let original = format_editable(&loaded);

    let script = format!("db.{collection}.updateOne({{ _id: ObjectId(\"{ADA}\") }}, {update})");
    let results = session.run(SCRATCH_DB, &script, 50).await.expect("run");
    assert_eq!(results.len(), 1);
    assert_eq!(results[0].error, None);
    assert_eq!(results[0].affected, Some(1));
    let changed = load_one(session.as_ref(), &target).await;

    let edited = original.replacen("\"Ada Lovelace\"", "\"Ada King\"", 1);
    let err = session
        .replace(&target, &original, &edited)
        .await
        .expect_err("stale original");
    assert_eq!(
        err.to_string(),
        "The document changed on the server after it was loaded. Reload it and apply your edit again."
    );
    assert_eq!(load_one(session.as_ref(), &target).await, changed);
    drop_scratch(collection).await;
}

#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn replace_refuses_when_the_document_changed() {
    assert_stale_replace_refused("replace_changed", "{ $set: { name: \"Other\" } }").await;
}

#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn replace_refuses_when_a_field_was_added() {
    assert_stale_replace_refused("replace_added", "{ $set: { extra: 1 } }").await;
}

const UNREPRESENTABLE: &str = "This document cannot be saved from its text form: it contains a value that Extended JSON cannot express exactly (for example a sub-document whose only key is \"$oid\"). Edit it with a query instead.";

#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn replace_explains_a_document_its_text_cannot_express() {
    let _scratch = SCRATCH.read().await;
    let session = connect(&root("")).await;
    let collection = "replace_wrapper_shaped";
    drop_scratch(collection).await;
    let coll = raw_client()
        .database(SCRATCH_DB)
        .collection::<Document>(collection);
    // Stored as a sub-document holding a string; its text reads back as an ObjectId.
    coll.insert_one(doc! { "_id": 1, "v": { "$oid": "65a0000000000000000000aa" } })
        .await
        .unwrap();
    let target = ns(SCRATCH_DB, collection);
    let loaded = load_one(session.as_ref(), &target).await;
    let original = format_editable(&loaded);
    let edited = format!(
        "{},\n  \"extra\": 1\n}}",
        original.strip_suffix("\n}").expect("pretty object")
    );
    let err = session
        .replace(&target, &original, &edited)
        .await
        .expect_err("text that cannot express the stored document");
    assert_eq!(err.to_string(), UNREPRESENTABLE, "{original}");
    // The driver's typed read already shows `v` as an ObjectId, so ask the server.
    let untouched = coll
        .count_documents(
            doc! { "_id": 1, "v": { "$type": "object" }, "extra": { "$exists": false } },
        )
        .await
        .unwrap();
    assert_eq!(untouched, 1);
    drop_scratch(collection).await;
}

#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn replace_refuses_a_case_change_under_an_insensitive_collation() {
    let _scratch = SCRATCH.read().await;
    let session = connect(&root("")).await;
    let collection = "replace_collation";
    drop_scratch(collection).await;
    let db = raw_client().database(SCRATCH_DB);
    db.run_command(doc! {
        "create": collection,
        "collation": { "locale": "en", "strength": 2 },
    })
    .await
    .unwrap();
    let coll = db.collection::<Document>(collection);
    coll.insert_one(doc! { "_id": 1, "name": "ada" })
        .await
        .unwrap();
    let target = ns(SCRATCH_DB, collection);
    let loaded = load_one(session.as_ref(), &target).await;
    let original = format_editable(&loaded);

    coll.update_one(doc! { "_id": 1 }, doc! { "$set": { "name": "Ada" } })
        .await
        .unwrap();

    let edited = format!(
        "{},\n  \"extra\": 1\n}}",
        original.strip_suffix("\n}").expect("pretty object")
    );
    let err = session
        .replace(&target, &original, &edited)
        .await
        .expect_err("stale original under a case-insensitive collation");
    assert!(err.to_string().contains("changed on the server"), "{err}");
    let stored = coll.find_one(doc! { "_id": 1 }).await.unwrap().unwrap();
    assert_eq!(stored, doc! { "_id": 1, "name": "Ada" });
    drop_scratch(collection).await;
}

#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn replace_handles_dotted_and_dollar_keys() {
    let _scratch = SCRATCH.read().await;
    let session = connect(&root("")).await;
    let target = scratch_copy("replace_odd", ("shop", "odd_keys"), doc! { "_id": 1 }).await;
    let loaded = load_one(session.as_ref(), &target).await;
    let original = format_editable(&loaded);
    let edited = original.replacen("\"edit me\"", "\"edited\"", 1);
    assert_ne!(original, edited);
    session
        .replace(&target, &original, &edited)
        .await
        .expect("replace");

    let reloaded = load_one(session.as_ref(), &target).await;
    assert_eq!(
        keys(&reloaded),
        ["_id", "10", "2", "a.b", "", "meta", "note"]
    );
    let text = |v: &str| DocValue::String { v: v.into() };
    assert_eq!(entry(&reloaded, "10"), &text("ten"));
    assert_eq!(entry(&reloaded, "2"), &text("two"));
    assert_eq!(entry(&reloaded, "a.b"), &text("dotted"));
    assert_eq!(entry(&reloaded, ""), &text("empty"));
    assert_eq!(entry(&reloaded, "note"), &text("edited"));
    assert_eq!(
        entry(&reloaded, "meta"),
        &DocValue::Object {
            entries: vec![
                ("$x".into(), DocValue::Int32 { v: "1".into() }),
                ("c.d".into(), DocValue::Int32 { v: "2".into() }),
            ]
        }
    );
    drop_scratch(&target.collection).await;
}

#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn replace_with_a_top_level_dollar_key_reports_the_server_error() {
    let _scratch = SCRATCH.read().await;
    let session = connect(&root("")).await;
    let target = scratch_copy("replace_dollar", ("shop", "odd_keys"), doc! { "_id": 1 }).await;
    let loaded = load_one(session.as_ref(), &target).await;
    let original = format_editable(&loaded);
    let edited = format!(
        "{},\n  \"$y\": 1\n}}",
        original.strip_suffix("\n}").expect("pretty object")
    );
    let err = session
        .replace(&target, &original, &edited)
        .await
        .expect_err("top-level $y");
    assert!(err.to_string().contains("$y"), "{err}");
    assert_eq!(load_one(session.as_ref(), &target).await, loaded);
    drop_scratch(&target.collection).await;
}

fn draft(keys: &[(&str, &str)]) -> IndexDraft {
    IndexDraft {
        name: None,
        keys: keys
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect(),
        unique: false,
        sparse: false,
        hidden: false,
        ttl_seconds: None,
        partial_filter: String::new(),
    }
}

async fn list_indexes(collection: &str) -> Vec<Document> {
    raw_client()
        .database(SCRATCH_DB)
        .run_cursor_command(doc! { "listIndexes": collection })
        .await
        .unwrap()
        .try_collect()
        .await
        .unwrap()
}

#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn create_and_drop_ttl_index() {
    let _scratch = SCRATCH.read().await;
    let session = connect(&root("")).await;
    let target = ns(SCRATCH_DB, "indexes");
    drop_scratch(&target.collection).await;
    session
        .create_collection(&target, None)
        .await
        .expect("create collection");
    let ttl = IndexDraft {
        ttl_seconds: Some(60),
        ..draft(&[("at", "1")])
    };
    assert_eq!(
        session.create_index(&target, &ttl).await.expect("ttl"),
        "at_1"
    );
    let compound = IndexDraft {
        name: Some("custom".into()),
        unique: true,
        hidden: true,
        partial_filter: "{ a: { $exists: true } }".into(),
        ..draft(&[("b", "-1"), ("a", "1")])
    };
    assert_eq!(
        session
            .create_index(&target, &compound)
            .await
            .expect("compound"),
        "custom"
    );

    let indexes = list_indexes("indexes").await;
    let spec = |name: &str| {
        indexes
            .iter()
            .find(|i| i.get_str("name") == Ok(name))
            .unwrap_or_else(|| panic!("{name} missing"))
            .clone()
    };
    assert_eq!(spec("at_1").get_i32("expireAfterSeconds"), Ok(60));
    let custom = spec("custom");
    assert_eq!(
        custom.get_document("key").unwrap(),
        &doc! { "b": -1, "a": 1 }
    );
    assert_eq!(custom.get_bool("unique"), Ok(true));
    assert_eq!(custom.get_bool("hidden"), Ok(true));
    assert_eq!(
        custom.get_document("partialFilterExpression").unwrap(),
        &doc! { "a": { "$exists": true } }
    );

    let bad = IndexDraft {
        partial_filter: "{ a: ".into(),
        ..draft(&[("c", "1")])
    };
    assert!(session.create_index(&target, &bad).await.is_err());

    session.drop_index(&target, "at_1").await.expect("drop ttl");
    session.drop_index(&target, "custom").await.expect("drop");
    assert_eq!(list_indexes("indexes").await.len(), 1);
    session
        .drop_collection(&target)
        .await
        .expect("drop collection");
    let names = raw_client()
        .database(SCRATCH_DB)
        .list_collection_names()
        .await
        .unwrap();
    assert!(!names.contains(&"indexes".to_string()));
}

#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn drop_id_index_is_refused() {
    let session = connect(&root("")).await;
    let err = session
        .drop_index(&ns("shop", "users"), "_id_")
        .await
        .expect_err("_id_");
    assert_eq!(err.to_string(), "The _id index cannot be dropped.");
}

#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn run_find_chain_and_insert_many() {
    let _scratch = SCRATCH.read().await;
    let session = connect(&root("")).await;
    let script = "use t9_run\n\
        db.chain.drop()\n\
        db.chain.insertMany([{ n: 1 }, { n: 2 }, { n: 3 }, { n: 4 }])\n\
        db.chain.find({ n: { $gte: 2 } }, { _id: 0 }).sort({ n: -1 }).limit(10)\n\
        db.chain.countDocuments({})\n\
        db.chain.aggregate([{ $sort: { n: 1 } }])\n\
        show collections\n\
        db.chain.bogus()\n\
        db.chain.find()";
    let results = session.run("shop", script, 2).await.expect("run");
    assert_eq!(results.len(), 8, "{results:#?}");
    for result in &results[..7] {
        assert_eq!(result.error, None, "{}", result.command);
        assert!(result.id.starts_with("res_"));
        assert!(!result.timestamp.is_empty());
    }
    assert_eq!(results[0].command, "use t9_run");
    assert_eq!(results[2].affected, Some(4));
    let n = |v: i32| DocValue::Object {
        entries: vec![("n".into(), DocValue::Int32 { v: v.to_string() })],
    };
    assert_eq!(results[3].documents, Some(vec![n(4), n(3)]));
    assert_eq!(results[4].value, Some(DocValue::Int64 { v: "4".into() }));
    assert_eq!(results[5].documents.as_ref().map(Vec::len), Some(2));
    assert_eq!(
        results[6].value,
        Some(DocValue::Array {
            items: vec![DocValue::String { v: "chain".into() }]
        })
    );
    let failed = &results[7];
    assert!(failed.error.is_some());
    let info = failed.error_info.as_ref().unwrap();
    assert_eq!(info.category, QueryErrorCategory::Syntax);
    let position = info.position.as_ref().unwrap();
    assert_eq!((position.line, position.column), (8, Some(10)));

    let stored = raw_client()
        .database("t9_run")
        .collection::<Document>("chain")
        .count_documents(doc! {})
        .await
        .unwrap();
    assert_eq!(stored, 4);
    let in_shop = raw_client()
        .database("shop")
        .list_collection_names()
        .await
        .unwrap();
    assert!(!in_shop.contains(&"chain".to_string()));

    let results = session
        .run(
            "shop",
            "db.adminCommand({ ping: 1 })\n\
             db.users.insertOne({ _id: ObjectId(\"65a000000000000000000001\") })\n\
             db.users.find()",
            5,
        )
        .await
        .expect("run");
    assert_eq!(results.len(), 2);
    assert!(matches!(results[0].value, Some(DocValue::Object { .. })));
    let dup = results[1].error_info.as_ref().expect("duplicate key");
    assert_eq!(dup.category, QueryErrorCategory::Constraint);

    raw_client().database("t9_run").drop().await.unwrap();
}

#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn export_ndjson_counts_documents() {
    let session = connect(&root("")).await;
    let request = |filter: &str, format| DocumentExportRequest {
        connection_id: String::new(),
        ns: ns("shop", "users"),
        filter: filter.into(),
        projection: String::new(),
        sort: "{ _id: 1 }".into(),
        format,
        mode: ExtJsonMode::Canonical,
        file_name: "users.json".into(),
        filters: Vec::new(),
        filter_types: Default::default(),
    };
    let bytes = session
        .export(&request("", DocumentExportFormat::Ndjson))
        .await
        .expect("export");
    let text = String::from_utf8(bytes).unwrap();
    let lines: Vec<&str> = text.lines().collect();
    assert_eq!(lines.len(), 24);
    let first: serde_json::Value = serde_json::from_str(lines[0]).unwrap();
    assert_eq!(first["credits"], serde_json::json!({ "$numberLong": "0" }));

    let active = raw_client()
        .database("shop")
        .collection::<Document>("users")
        .count_documents(doc! { "active": true })
        .await
        .unwrap();
    let csv = session
        .export(&request("{ active: true }", DocumentExportFormat::Csv))
        .await
        .expect("csv");
    let csv = String::from_utf8(csv).unwrap();
    assert!(csv.starts_with("_id,name,email,age,address,"), "{csv}");
    let array = session
        .export(&request(
            "{ active: true }",
            DocumentExportFormat::JsonArray,
        ))
        .await
        .expect("json");
    let parsed: Vec<serde_json::Value> = serde_json::from_slice(&array).unwrap();
    assert_eq!(parsed.len() as u64, active);

    assert!(session
        .export(&request("{ active: ", DocumentExportFormat::Ndjson))
        .await
        .is_err());
}

#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn sample_fields_summarizes_users() {
    let session = connect(&root("")).await;
    let sample = session
        .sample_fields(&ns("shop", "users"), 100)
        .await
        .expect("sample");
    assert_eq!(sample.sampled, 24);
    let age = sample.fields.iter().find(|f| f.path == "age").unwrap();
    assert_eq!(
        age.types,
        vec![("int".to_string(), 23), ("string".to_string(), 1)]
    );
    let city = sample
        .fields
        .iter()
        .find(|f| f.path == "address.city")
        .unwrap();
    assert_eq!(city.present_in, 24);
    assert!(sample.fields.iter().any(|f| f.path == "tags[]"));
}

fn validator(action: &str) -> CollectionValidator {
    CollectionValidator {
        kind: ValidatorKind::JsonSchema,
        schema: r#"{ "bsonType": "object", "required": ["name"] }"#.into(),
        level: "moderate".into(),
        action: action.into(),
    }
}

#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn apply_runs_in_order_and_stops_at_failure() {
    let _scratch = SCRATCH.read().await;
    let session = connect(&root("")).await;
    let target = scratch_copy(
        "apply_order",
        ("shop", "users"),
        doc! { "_id": ObjectId::parse_str(ADA).unwrap() },
    )
    .await;
    let loaded = load_one(session.as_ref(), &target).await;
    let original = format_editable(&loaded);
    let edited = original.replacen("\"Ada Lovelace\"", "\"Ada King\"", 1);
    let results = session
        .apply(
            &target,
            &[
                DocumentOp::Replace {
                    original: original.clone(),
                    replacement: edited,
                },
                DocumentOp::Replace {
                    original,
                    replacement: "{ \"name\": \"stale\" }".into(),
                },
                DocumentOp::DeleteAll,
            ],
        )
        .await
        .expect("apply");
    assert_eq!(results.len(), 2, "the third op is not attempted");
    assert!(results[0].ok && results[0].error.is_none());
    assert!(!results[1].ok);
    assert!(results[1]
        .error
        .as_deref()
        .unwrap()
        .contains("changed on the server"));
    let after = load_one(session.as_ref(), &target).await;
    assert_eq!(
        entry(&after, "name"),
        &DocValue::String {
            v: "Ada King".into()
        }
    );
    drop_scratch(&target.collection).await;
}

#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn apply_replace_keeps_types() {
    let _scratch = SCRATCH.read().await;
    let session = connect(&root("")).await;
    let target = scratch_copy(
        "apply_types",
        ("shop", "users"),
        doc! { "_id": ObjectId::parse_str(ADA).unwrap() },
    )
    .await;
    let loaded = load_one(session.as_ref(), &target).await;
    let original = format_editable(&loaded);
    let edited = original.replacen("\"Ada Lovelace\"", "\"Ada King\"", 1);
    let results = session
        .apply(
            &target,
            &[DocumentOp::Replace {
                original,
                replacement: edited,
            }],
        )
        .await
        .expect("apply");
    assert!(results[0].ok, "{:?}", results[0].error);
    let reloaded = load_one(session.as_ref(), &target).await;
    assert!(matches!(
        entry(&reloaded, "credits"),
        DocValue::Int64 { .. }
    ));
    assert!(matches!(
        entry(&reloaded, "balance"),
        DocValue::Decimal128 { .. }
    ));
    assert!(matches!(
        entry(&reloaded, "createdAt"),
        DocValue::Date { .. }
    ));
    drop_scratch(&target.collection).await;
}

#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn apply_delete_all_and_drop() {
    let _scratch = SCRATCH.read().await;
    let session = connect(&root("")).await;
    let target = scratch_copy("apply_delete", ("shop", "users"), doc! {}).await;
    let results = session
        .apply(
            &target,
            &[DocumentOp::Delete {
                ids: vec![format!("{{ \"$oid\": \"{ADA}\" }}")],
            }],
        )
        .await
        .expect("apply");
    assert_eq!(results[0].affected, Some(1));
    let results = session
        .apply(&target, &[DocumentOp::DeleteAll])
        .await
        .expect("apply");
    assert!(results[0].ok && results[0].affected.unwrap() >= 1);
    let page = session
        .find(&find_request(target.clone(), ""))
        .await
        .unwrap();
    assert!(page.documents.is_empty());
    let results = session
        .apply(&target, &[DocumentOp::Drop])
        .await
        .expect("apply");
    assert!(results[0].ok, "{:?}", results[0].error);
    let schema = session.introspect().await.unwrap();
    assert!(!schema
        .collections
        .iter()
        .any(|c| c.database == SCRATCH_DB && c.name == "apply_delete"));
}

fn insert_many(documents: &[&str], first_id: Option<&str>) -> DocumentOp {
    DocumentOp::InsertMany {
        documents: documents.iter().map(|text| text.to_string()).collect(),
        first_id: first_id.map(str::to_string),
    }
}

async fn scratch_documents(collection: &str) -> Vec<Document> {
    raw_client()
        .database(SCRATCH_DB)
        .collection::<Document>(collection)
        .find(doc! {})
        .await
        .unwrap()
        .try_collect()
        .await
        .unwrap()
}

#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn insert_many_keeps_order_and_types() {
    let _scratch = SCRATCH.read().await;
    let session = connect(&root("")).await;
    let target = ns(SCRATCH_DB, "insert_many_types");
    drop_scratch(&target.collection).await;
    let results = session
        .apply(
            &target,
            &[insert_many(
                &[
                    r#"{"_id": {"$oid": "65a000000000000000000001"}, "at": {"$date": "2026-01-31T10:00:00.000Z"}, "price": {"$numberDecimal": "10.50"}}"#,
                    r#"{"_id": "b", "n": 9007199254740993}"#,
                    r#"{"_id": "a"}"#,
                ],
                None,
            )],
        )
        .await
        .expect("apply");
    assert!(results[0].ok, "{:?}", results[0].error);
    assert_eq!(results[0].affected, Some(3));
    let stored = scratch_documents(&target.collection).await;
    let id = ObjectId::parse_str(ADA).unwrap();
    assert_eq!(
        stored,
        [
            doc! {
                "_id": id,
                "at": DateTime::parse_rfc3339_str("2026-01-31T10:00:00.000Z").unwrap(),
                "price": "10.50".parse::<Decimal128>().unwrap(),
            },
            doc! { "_id": "b", "n": 9_007_199_254_740_993_i64 },
            doc! { "_id": "a" },
        ]
    );
    drop_scratch(&target.collection).await;
}

#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn insert_many_reports_what_was_inserted() {
    let _scratch = SCRATCH.read().await;
    let session = connect(&root("")).await;
    let target = ns(SCRATCH_DB, "insert_many_partial");
    drop_scratch(&target.collection).await;
    let results = session
        .apply(
            &target,
            &[
                insert_many(
                    &[
                        r#"{"_id": 1}"#,
                        r#"{"_id": 2}"#,
                        r#"{"_id": 3}"#,
                        r#"{"_id": 1}"#,
                        r#"{"_id": 5}"#,
                    ],
                    None,
                ),
                insert_many(&[r#"{"_id": 6}"#], None),
            ],
        )
        .await
        .expect("apply");
    assert_eq!(results.len(), 1, "the second op is not attempted");
    assert!(!results[0].ok);
    assert_eq!(results[0].affected, Some(3));
    assert!(results[0].error.as_deref().unwrap().contains("E11000"));
    assert_eq!(scratch_documents(&target.collection).await.len(), 3);
    drop_scratch(&target.collection).await;
}

/// The driver splits an insert over 48 MB into several commands, and the server counts from zero in each.
#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn insert_many_counts_across_driver_batches() {
    let _scratch = SCRATCH.read().await;
    let session = connect(&root("")).await;
    let target = ns(SCRATCH_DB, "insert_many_batches");
    drop_scratch(&target.collection).await;
    let filler = "x".repeat(12_000_000);
    let documents: Vec<String> = [1, 2, 3, 4, 5, 1]
        .iter()
        .map(|id| format!(r#"{{"_id": {id}, "filler": "{filler}"}}"#))
        .collect();
    let results = session
        .apply(
            &target,
            &[DocumentOp::InsertMany {
                documents,
                first_id: None,
            }],
        )
        .await
        .expect("apply");
    assert!(!results[0].ok);
    assert_eq!(results[0].affected, Some(5));
    let stored = raw_client()
        .database(SCRATCH_DB)
        .collection::<Document>(&target.collection)
        .count_documents(doc! {})
        .await
        .unwrap();
    assert_eq!(stored, 5);
    drop_scratch(&target.collection).await;
}

#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn insert_many_with_bad_text_inserts_nothing() {
    let _scratch = SCRATCH.read().await;
    let session = connect(&root("")).await;
    let target = ns(SCRATCH_DB, "insert_many_bad_text");
    drop_scratch(&target.collection).await;
    let results = session
        .apply(
            &target,
            &[insert_many(&[r#"{"_id": 1}"#, r#"{"_id": "#], None)],
        )
        .await
        .expect("apply");
    assert!(!results[0].ok);
    assert_eq!(results[0].affected, Some(0));
    assert!(scratch_documents(&target.collection).await.is_empty());
}

#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn insert_many_sent_twice_duplicates_nothing() {
    let _scratch = SCRATCH.read().await;
    let session = connect(&root("")).await;
    let target = ns(SCRATCH_DB, "insert_many_twice");
    drop_scratch(&target.collection).await;
    let op = insert_many(
        &[r#"{"a": 1}"#, r#"{"_id": "own", "a": 2}"#, r#"{"a": 3}"#],
        Some("65a0000000000000000000ff"),
    );
    let results = session
        .apply(&target, std::slice::from_ref(&op))
        .await
        .expect("apply");
    assert!(results[0].ok, "{:?}", results[0].error);
    let stored = scratch_documents(&target.collection).await;
    let expected = [
        doc! { "_id": ObjectId::parse_str("65a0000000000000000000ff").unwrap(), "a": 1 },
        doc! { "_id": "own", "a": 2 },
        doc! { "_id": ObjectId::parse_str("65a000000000000000000101").unwrap(), "a": 3 },
    ];
    assert_eq!(stored, expected);
    let results = session.apply(&target, &[op]).await.expect("apply");
    assert!(!results[0].ok);
    assert_eq!(results[0].affected, Some(0));
    assert_eq!(scratch_documents(&target.collection).await.len(), 3);
    drop_scratch(&target.collection).await;
}

#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn create_with_validator_and_read_it_back() {
    let _scratch = SCRATCH.read().await;
    let session = connect(&root("")).await;
    let target = ns(SCRATCH_DB, "with_validator");
    drop_scratch(&target.collection).await;
    session
        .create_collection(&target, Some(&validator("warn")))
        .await
        .expect("create");
    let schema = session.introspect().await.unwrap();
    let read = find(&schema, SCRATCH_DB, "with_validator")
        .validator
        .clone()
        .expect("validator");
    assert_eq!(read.action, "warn");
    assert_eq!(read.level, "moderate");
    assert!(read.schema.contains("\"required\""), "{}", read.schema);
    drop_scratch("no_validator").await;
    session
        .create_collection(&ns(SCRATCH_DB, "no_validator"), None)
        .await
        .expect("create without validator");
    drop_scratch("no_validator").await;
    drop_scratch(&target.collection).await;
}

#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn set_validator_replaces_and_removes() {
    let _scratch = SCRATCH.read().await;
    let session = connect(&root("")).await;
    let target = ns(SCRATCH_DB, "set_validator");
    drop_scratch(&target.collection).await;
    session.create_collection(&target, None).await.unwrap();
    let before = session.schema_fingerprint().await.unwrap();
    session
        .set_validator(&target, Some(&validator("error")))
        .await
        .expect("set");
    assert_ne!(before, session.schema_fingerprint().await.unwrap());
    let schema = session.introspect().await.unwrap();
    let read = find(&schema, SCRATCH_DB, "set_validator")
        .validator
        .clone()
        .unwrap();
    assert_eq!(read.action, "error");
    session
        .insert(&target, r#"{ "other": 1 }"#)
        .await
        .expect_err("validator rejects a document without name");

    session.set_validator(&target, None).await.expect("remove");
    let schema = session.introspect().await.unwrap();
    assert!(find(&schema, SCRATCH_DB, "set_validator")
        .validator
        .is_none());
    session
        .insert(&target, r#"{ "other": 1 }"#)
        .await
        .expect("no validator, no rejection");
    drop_scratch(&target.collection).await;
}

#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn query_validator_round_trips() {
    let _scratch = SCRATCH.read().await;
    let session = connect(&root("")).await;
    let target = ns(SCRATCH_DB, "query_validator");
    drop_scratch(&target.collection).await;
    let query = CollectionValidator {
        kind: ValidatorKind::Query,
        schema: r#"{ "name": { "$type": "string" } }"#.into(),
        level: "strict".into(),
        action: "error".into(),
    };
    session
        .create_collection(&target, Some(&query))
        .await
        .expect("create");
    let read = find(
        &session.introspect().await.unwrap(),
        SCRATCH_DB,
        "query_validator",
    )
    .validator
    .clone()
    .unwrap();
    assert_eq!(read.kind, ValidatorKind::Query);
    session
        .set_validator(&target, Some(&read))
        .await
        .expect("saving the read validator unchanged");
    let again = find(
        &session.introspect().await.unwrap(),
        SCRATCH_DB,
        "query_validator",
    )
    .validator
    .clone()
    .unwrap();
    assert_eq!(again, read);
    session
        .insert(&target, r#"{ "name": 5 }"#)
        .await
        .expect_err("name must be a string");
    drop_scratch(&target.collection).await;
}

/// Every object key in the serialized schema, at any depth.
fn json_keys(value: &serde_json::Value, keys: &mut std::collections::BTreeSet<String>) {
    match value {
        serde_json::Value::Object(map) => {
            for (key, value) in map {
                keys.insert(key.clone());
                json_keys(value, keys);
            }
        }
        serde_json::Value::Array(items) => items.iter().for_each(|item| json_keys(item, keys)),
        _ => {}
    }
}

#[tokio::test]
#[ignore = "requires local MongoDB (docker compose up -d --wait mongo)"]
async fn introspect_has_no_platform_fields() {
    let schema = connect(&root(""))
        .await
        .introspect()
        .await
        .expect("introspect");
    assert!(!schema.collections.is_empty());
    let mut keys = Default::default();
    json_keys(
        &serde_json::to_value(&schema).expect("serialize"),
        &mut keys,
    );
    for field in [
        "managed",
        "rowsReadOnly",
        "rowSecurity",
        "policies",
        "viewOptions",
    ] {
        assert!(!keys.contains(field), "{field}");
    }
}
