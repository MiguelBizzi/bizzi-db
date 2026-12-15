# MongoDB and a multi-paradigm engine boundary

MongoDB is the fourth engine and the first that is not relational. The engine boundary grows a paradigm axis (`relational` | `document`) so a document engine plugs in beside the SQL engines without pretending a collection is a table. Implementation plan: `docs/superpowers/plans/2026-11-17-mongodb-multi-paradigm.md`.

## Brief

Bizzi DB supports PostgreSQL, MySQL, and SQL Server. MongoDB must reach functional parity, adapted to documents:

- **Connection:** MongoDB connection strings (`mongodb://`, `mongodb+srv://`) and authentication.
- **Introspection:** databases and collections, not schemas and tables.
- **Data viewing:** JSON documents, including nested objects and arrays, in a navigable view that replaces the grid.
- **Querying:** an editor for MongoDB's query language and execution model.
- **Data editing:** modify fields, add fields, edit nested structures.
- **Indexes:** view and manage collection indexes.
- **Export:** collection data as JSON arrays, accurately.

Architectural requirements:

- The core app (UI, state) stays engine-agnostic. MongoDB logic lives inside its own boundary.
- A document is not a row. Where MongoDB differs from SQL, the product shows the difference instead of hiding it.
- PostgreSQL, MySQL, and SQL Server keep working exactly as before.
- The next paradigm (key-value, graph) is added by filling in the same boundary, not by re-architecting.

Success: users connect to MongoDB, browse collections, inspect and edit documents; the UI feels designed for documents; the abstraction handles both models; no SQL regression.

## Capability table

`EngineSpec` (`crates/core/src/engines.rs`) carries the paradigm, default port 27017 and the allowed `params`; `DocumentEngineMeta` (`packages/database/src/mongo.ts`) carries what the UI may offer. A false flag hides the control.

| Flag | MongoDB |
|---|---|
| `paradigm` | `document` (`DocumentAdapter` / `DocumentSession`; desktop `EngineKind::Document`, `LiveSession::Document`) |
| `databaseOptional` | yes: the sidebar lists every database the user may list, and a user without `listDatabases` still gets a working sidebar |
| `portHiddenBy` | `srv` (SRV records carry the port) |
| `views` | yes, read-only |
| `textIndexes`, `geoIndexes` (2dsphere), `hashedIndexes` | yes |
| `ttlIndexes`, `hiddenIndexes`, `partialIndexes` | yes |
| Connection params | `srv`, `authSource`, `authMechanism` (`""`, `SCRAM-SHA-1`, `SCRAM-SHA-256`), `replicaSet`, `directConnection`, `readPreference`, `hosts` |
| Editor | JavaScript-flavoured shell syntax, parsed in Rust, never evaluated |

## Behaviour worth knowing

- Documents cross IPC as a typed ordered tree with numbers as strings, so `Int64`, `Decimal128` and doubles survive. Edits travel as text and are parsed in Rust.
- Profiles may omit username and password for servers without authentication. Once a username is set, the password is required, in the form and in Rust (`password_required`).
- A pasted URI may carry `retryWrites`, `retryReads`, `w` and `appName`, which Atlas puts in every "Connect → Drivers" string. They are ignored (the driver defaults apply and the app sets its own name), and the form lists them under the connection string. Any other option outside the connection params is rejected.
- Saving a whole-document replace is guarded by `{ _id, $expr: { $eq: ["$$ROOT", { $literal: original }] } }` with simple collation. Field order, added fields, odd keys and case-insensitive collations are all handled. The original is the document as it was when its first edit was staged, so a change someone else makes before Apply stops that replace; it stays staged and the message says to reload.
- A user without `listDatabases`, `collStats` or `listIndexes` still gets a working sidebar, with unknown counts.
- The query editor parses shell syntax in Rust and never evaluates JavaScript. `runCommand` and `adminCommand` pass the command unchanged.

## Parity matrix

| Job | MongoDB |
|---|---|
| Connect, TLS modes, SCRAM auth, SRV, replica set seed list, SSH (single host, direct) | Implemented |
| Browse databases and collections, views, time-series | Implemented. Views and time-series are read-only: no inline edit, insert, clone, edit or delete, and the menu commands are disabled on their tabs, which show a read-only badge. Time-series collections still take secondary indexes; views have none of their own, so New Index and index drops are hidden there |
| View documents in the table grid or as JSON, paging, field sampling | Implemented. One column per top-level field (`_id` first); nested objects and arrays are JSON cells, not flattened columns. A field a document lacks is a missing cell, distinct from null |
| Filter, sort, columns | Implemented with the SQL filter bar. Values are typed from the BSON types the field has held. `IS NULL` matches null and missing fields, MongoDB's own meaning; `IS NOT NULL` is `$ne: null`. An Advanced switch swaps the bar for a raw shell filter. Sort is the grid's header sort, page-local as in SQL. Hiding columns is UI-only: documents are always fetched whole, so there is no projection, which keeps the save guard and JSON mode complete |
| Edit, insert, clone, delete documents | Implemented. Cell edits (set, add, remove field), Edit Document… and deletes stage in Pending Changes; insert and clone run immediately, as SQL inserts do. Each edited document applies as one whole-document replace guarded by its original |
| Query editor | Implemented: shell syntax parsed in Rust, not evaluated; `runCommand`/`adminCommand` unrestricted |
| Indexes: single, compound, text, 2dsphere, hashed, unique, sparse, partial, TTL, hidden | Implemented in the Structure view. Creating runs immediately; dropping stages in Pending Changes. `_id_` cannot be dropped |
| Collection Structure view: fields found in the data, validation rules, indexes | Implemented. Validation rules edit in the same field grid as the create designer and stage as a `collMod`; a validator the grid cannot read is shown as JSON |
| New Collection designer with validation rules | Implemented: optional fields with a type and required flag become a `$jsonSchema` validator with `validationLevel: "moderate"`; `validationAction` is `warn` unless "Reject documents that break these rules" is checked |
| Export JSON array, NDJSON, CSV (relaxed or canonical EJSON) | Implemented |
| Pending Changes review | Implemented: document edits, deletes, truncate, drop, validation changes and index drops stage like SQL changes, with shell-syntax previews. Apply runs them in order and stops at the first failure: what succeeded leaves staging, the failed change and everything after it stay staged. Not transactional, since standalone servers have no multi-document transactions, so changes applied before a failure stay applied |
| Database metrics | Not available for MongoDB yet: the command, toolbar button and palette action are disabled or hidden |
| ERD, relational schema designer (columns, foreign keys), view designer, routines | Excluded: no relational schema; collections use the New Collection designer and Structure view instead; `views` designer deferred |
| JavaScript functions (`$where`, `$function`, `mapReduce` bodies, shell loops) | Excluded: nothing typed is evaluated |
| Kerberos, LDAP, X.509, AWS IAM, OIDC auth | Excluded: SCRAM only in this release |

## Deliberate limits

| Limit | Reason |
|---|---|
| A stored document with a single key that is an Extended-JSON wrapper (such as `{"$oid": …}` as data) displays but cannot be edited as text; saving it says "This document cannot be saved from its text form … Edit it with a query instead." rather than offering a reload | Extended JSON is ambiguous there: the text would read back as the wrapped value, not the document. When a guarded replace matches nothing, the document is read again by `_id`; if it still prints as the loaded text, nobody changed it, so a reload would fail the same way. |
| The save guard compares by MongoDB value equality, so a concurrent change of only a numeric type with an equal value (Int64 5 to Double 5.0) is not detected | `$eq` treats equal numbers of different types as equal. |
| A very large collection export is built in memory before the save dialog writes it | The export is returned as one text and the save dialog writes it; the app grants no Tauri fs plugin to stream to a file. |
| Authentication is SCRAM only (`authMechanism` allows `""`, `SCRAM-SHA-1`, `SCRAM-SHA-256`) | The other mechanisms need Kerberos, LDAP, certificate or cloud-identity plumbing this client does not have. |
| An SSH tunnel reaches a single host: SRV and extra hosts are rejected with SSH, and tunnelled connections force `directConnection` | The driver would otherwise discover and dial members the tunnel does not forward. |
| With SSH and verified TLS, the certificate is checked against the tunnel's local address | Same as the SQL engines; use `Require` or a certificate for that name. |
| Sharded `$collStats` counts read the first shard only | The sidebar count is approximate by design; the exact count is one query away. |

## Seed and tests

`docker/mongo` seeds `shop` and `analytics` and the users `root`/`mongo`, `reader`/`reader` (read on `shop`) and `limited`/`limited` (role `limitedReader`: `find` and `listCollections` on `shop`, no `collStats` or `listIndexes`), on `127.0.0.1:27018`. `crates/mongo/tests/session.rs` is ignored unless the server is up; it runs `assert_document_session` and adds the cases only MongoDB has. CI runs it against a `mongo:8.0` service and loads the seed with `mongosh`. See `docker/README.md`.
