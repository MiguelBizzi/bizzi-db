# MongoDB SQL-Parity Screens Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** MongoDB collections open in the SQL `TableDataGrid`, stage edits in the shared Pending Changes drawer, filter through the SQL filter bar, create through the table designer, show a table-style Structure view, and get SQL-quality editor colors and completion.

**Architecture:** Approach A from the spec: the SQL components gain narrow, tested seams (a cell codec, a change-preview/apply seam, filter columns, an insert statement builder, a designer mode), and MongoDB plugs into them. Rust gains a filter translator, an ordered `apply` for document operations, a value parser exposed over IPC, and validator support. The document tree, per-document edit bar and raw sort/projection boxes are removed.

**Tech Stack:** React 19 + TypeScript (Bun tests), Tauri 2.2 IPC, Rust (`db-core`, `db-mongo` on `mongodb =3.10.1`), CodeMirror 6.

**Spec:** `docs/superpowers/specs/2026-11-18-mongodb-sql-parity-design.md` (read it first). Earlier context: `docs/superpowers/specs/2026-11-17-mongodb-multi-paradigm-design.md`.

## Global Constraints

- PostgreSQL, MySQL and SQL Server screens and behaviour do not change; every shared-component seam defaults to today's SQL behaviour and has a SQL regression test.
- One component per job: no second grid, drawer, filter bar or designer for MongoDB.
- No engine-name comparisons in shared UI (`apps/desktop/src/lib/dialectBoundary.test.ts`); branch on `engineMeta(dialect)?.paradigm`, capability flags, or a value passed in by the MongoDB caller.
- Documents cross IPC as `DocValue` (numbers as strings, entries as ordered pairs); edits travel as editable text parsed in Rust. Never `Number(...)` a document number.
- The whole-document save guard (`{ _id, $expr: { $eq: ["$$ROOT", { $literal: original }] } }`, simple collation) stays; the original is snapshotted when a document's first edit is staged.
- Inserts run immediately; cell edits, deletes, truncate/drop, index drops and validation-rule changes stage in Pending Changes. Index creation and collection creation run immediately.
- Apply runs document operations in order, stops at the first failure, removes succeeded changes from staging, keeps the failed one and the rest. No transaction.
- `IS NULL` → `{ field: null }` (matches null and missing). Validation rules default to `validationAction: "warn"`, `validationLevel: "moderate"`.
- Columns menu hides columns in the UI only; `documents_find` never sends a projection from the grid.
- Project rules: `CLAUDE.md`, `AGENTS.md`, `.claude/rules/*` (TDD, menus and shortcuts, modal gate, comments explain constraints only, no `innerHTML`, no store). Every IPC command in `apps/desktop/src-tauri/permissions/app.toml`. Commits signed off (hook) with no `Co-Authored-By` trailer (user request on this branch).

## Review Focus

1. **Type kept through stage → apply:** editing `name` on a document with Int64 `credits`, Decimal128 `balance`, Date `createdAt` writes those back with the same types. Pinned in Task 6 (`documentOpsForBundle keeps untouched field types`) and Task 2 live (`apply_replace_keeps_types`).
2. **Staged edit outlives the page:** stage an edit, page away and refresh, then apply → it saves against the snapshot; if someone else changed the document meanwhile, the apply reports the conflict and the change stays staged. Pinned in Task 6 (`snapshot survives reload`, `conflict keeps change staged`).
3. **Missing vs null:** a field absent from a document shows as missing (not NULL); editing it adds the field; "Set NULL" stores null; "Remove field" removes it; filter `x IS NULL` also matches missing. Pinned in Task 4 and Task 1.
4. **SQL grid unchanged:** display, edit text, JSON detection, filter-from-cell, clipboard and pending-insert text for SQL rows are byte-identical to before. Pinned in Task 3 (`sqlCellCodec matches legacy grid behaviour`).
5. **Mixed-type filter:** `price > 5` on a field holding both `10` and `"9.99"` matches the numeric documents; a partially failing apply (second op fails) keeps op 2+ staged and drops op 1. Pinned in Task 1 (`mixed_numeric_and_string_builds_or`) and Task 6 (`partial apply keeps the rest staged`).

---

## File Structure

| Path | Responsibility |
|---|---|
| `crates/mongo/src/filter.rs` (new) | `FilterClause[]` + field types → BSON filter. |
| `crates/core/src/document.rs` | `FindRequest.filters/filter_types`, `DocumentOp`, `DocumentOpResult`, `CollectionValidator`, `CollectionSchema.validator`, trait `apply`, `set_validator`, `create_collection(.., validator)`. |
| `crates/mongo/src/session.rs`, `objects.rs` | `find` uses filters; `apply`; validator create/set; introspect validator. |
| `apps/desktop/src-tauri/src/documents.rs` | `documents_apply`, `document_value_parse`, `collection_set_validator`; `collection_create` validator arg. |
| `packages/shared/src/index.ts`, `packages/core/src/documents.ts` | TS mirrors and wrappers. |
| `apps/desktop/src/lib/cellCodec.ts` (new) | `CellCodec` interface + `sqlCellCodec` (today's behaviour). |
| `apps/desktop/src/lib/document/documentCellCodec.ts` (new) | MongoDB codec, `MISSING_FIELD`, `REMOVE_FIELD`. |
| `apps/desktop/src/lib/document/collectionTable.ts` (new) | Synthetic `TableSchema` + rows from documents; filter columns and field types. |
| `apps/desktop/src/lib/document/documentPending.ts` (new) | Stage cell edits with snapshots; whole-document diff staging. |
| `apps/desktop/src/lib/document/documentPlan.ts` (new) | Pending bundle → `DocumentOp[]`; shell preview text; apply result → remaining pending. |
| `apps/desktop/src/lib/document/documentInsert.ts` (new) | Insert drawer fields → editable document text. |
| `apps/desktop/src/lib/document/validator.ts` (new) | Field rows ⇄ `$jsonSchema` validator. |
| `apps/desktop/src/components/TableView/*`, `PendingChanges/PendingChangesDrawer.tsx`, `SchemaView/CreateTableDesigner.tsx` | Seams (props defaulting to SQL). |
| `apps/desktop/src/components/DocumentView/CollectionView.tsx` | Tab shell rendering `TableDataGrid` / JSON. |
| `apps/desktop/src/components/DocumentView/CollectionStructure.tsx` (new) | Structure view (fields, validation rules, indexes). |
| `apps/desktop/src/lib/sqlSyntaxTheme.ts`, `lib/document/shellComplete.ts`, `components/DocumentView/DocumentCodeEditor.tsx`, `ShellInput.tsx` | Editor colors and completion. |

---

### Task 1: Rust filter translator and filtered `find`

**Files:**
- Create: `crates/mongo/src/filter.rs`
- Modify: `crates/core/src/document.rs` (`FindRequest`), `crates/mongo/src/lib.rs`, `crates/mongo/src/session.rs` (`find`), `packages/shared/src/index.ts` (`FindRequest`)
- Test: unit tests in `filter.rs`; live test in `crates/mongo/tests/session.rs`

**Interfaces:**
- Produces: `FindRequest { …, filters: Vec<TableFilter> /* #[serde(default)] */, filter_types: BTreeMap<String, Vec<String>> /* #[serde(default)]; field path → BSON type aliases seen */ }` (TS: `filters?: FilterClause[]; filterTypes?: Record<string, string[]>`). `pub fn filter_document(filters: &[TableFilter], types: &BTreeMap<String, Vec<String>>) -> Result<Document, String>` in `crates/mongo/src/filter.rs`. Rule in `find`: non-empty `filters` → use `filter_document` and ignore `filter` text; else the raw `filter` text as today.
- Uses the existing Rust `TableFilter` / `FilterOperator` (`crates/core/src/types.rs`), the same type relational previews use.

- [ ] **Step 1: Write failing unit tests in `filter.rs`**: `equality_uses_field_type` (`age = 30`, types `["int"]` → `{age: 30i32}` numeric); `like_becomes_anchored_regex` (`name LIKE 'Ad%'` → `/^Ad.*$/`; `a.b_c` with `_` → `.`, other regex chars escaped); `ilike_is_case_insensitive` (options `"i"`); `in_list` (`IN` value `a, b` → `$in`, each element typed); `is_null_and_is_not_null` (`{x: null}` / `{x: {$ne: null}}`); `object_id_from_hex` (types `["objectId"]`, 24-hex text → ObjectId); `date_from_iso`; `bool_from_text`; `mixed_numeric_and_string_builds_or` (types `["int","string"]`, `price > 5` → `{$or:[{price:{$gt:5}},{price:{$gt:"5"}}]}`); `numeric_types_collapse_to_one_candidate` (types `["int","double","long"]` → single numeric candidate, no `$or`); `unknown_types_are_string_plus_number` (no entry → `$or` of string and number when the text is numeric, string only otherwise); `clauses_combine_with_and`; `dotted_path_kept_verbatim` (`address.city`).
- [ ] **Step 2:** `cargo test -p db-mongo filter` → FAIL (module missing).
- [ ] **Step 3:** Implement `filter_document`. Number candidate: integer text in i32 range → Int32, in i64 → Int64, else Double; Decimal128 only when the field's only numeric type is `decimal`. Combine conditions with `$and` (single clause → bare).
- [ ] **Step 4:** Add `filters` + `filter_types` to `FindRequest` (Rust and TS, defaults), use them in `find`. Live test `find_with_filter_clauses` against seed `shop.users` (`age > 30` with types `["int","string"]` returns documents and no error; `email IS NULL` includes the document lacking `email`).
- [ ] **Step 5:** `cargo test -p db-mongo` and `docker compose up -d --wait mongo && cargo test -p db-mongo -- --include-ignored` → PASS. `cargo clippy -p db-mongo -p db-core --all-targets` clean.
- [ ] **Step 6: Commit** `feat(mongo): translate grid filter clauses into MongoDB filters`

### Task 2: Rust apply, value parse, validators; IPC

**Files:**
- Modify: `crates/core/src/document.rs`, `crates/mongo/src/session.rs`, `crates/mongo/src/objects.rs`, `apps/desktop/src-tauri/src/documents.rs`, `apps/desktop/src-tauri/src/lib.rs` (`invoke_handler`), `apps/desktop/src-tauri/permissions/app.toml`, `packages/shared/src/index.ts`, `packages/core/src/documents.ts`
- Test: unit tests in `session.rs`/`objects.rs` where pure; live tests in `crates/mongo/tests/session.rs`; `ipcPermissions.test.ts`

**Interfaces:**
- Produces (Rust, serde camelCase, TS mirrors identical):
  - `enum DocumentOp` tagged `kind`: `Replace { original: String, replacement: String }`, `Delete { ids: Vec<String> }`, `DeleteAll`, `Drop`.
  - `struct DocumentOpResult { ok: bool, affected: Option<u64>, error: Option<String> }`.
  - `struct CollectionValidator { schema: String /* editable text of the $jsonSchema document */, level: String /* "moderate" */, action: String /* "warn" | "error" */ }`; `CollectionSchema.validator: Option<CollectionValidator>` (`#[serde(default)]`), filled from `listCollections` `options.validator.$jsonSchema` / `validationLevel` / `validationAction` (non-`$jsonSchema` validators → `schema` holds the whole validator's editable text).
  - Trait: `async fn apply(&self, ns: &Namespace, ops: &[DocumentOp]) -> Result<Vec<DocumentOpResult>, AdapterError>` (runs in order; stops after the first `ok: false`; result length = ops attempted); `async fn set_validator(&self, ns: &Namespace, validator: Option<&CollectionValidator>) -> Result<(), AdapterError>` (`collMod`; `None` removes it: `validator: {}`, `validationLevel: "off"`); `create_collection(&self, ns, validator: Option<&CollectionValidator>)`.
  - IPC + wrappers: `documents_apply` → `documentsApply(connectionId, ns, ops): Promise<DocumentOpResult[]>`; `document_value_parse` → `documentValueParse(text): Promise<DocValue>` (no connection; `values::parse_editable_value`, error string on failure); `collection_set_validator` → `collectionSetValidator(connectionId, ns, validator | null)`; `collection_create` gains `validator?: CollectionValidator | null` → `collectionCreate(connectionId, ns, validator?)`.
  - `documents_apply` records one history item per op through the existing mutation-history helper (no document bodies).

- [ ] **Step 1: Failing tests.** Live: `apply_runs_in_order_and_stops_at_failure` (scratch collection: replace OK, then a replace with a stale original → results `[ok, err]`, a third op not attempted, first change persisted); `apply_replace_keeps_types` (Int64/Decimal128/Date untouched after replacing only `name`); `apply_delete_all_and_drop`; `create_with_validator_and_read_it_back` (introspection returns the validator with `action: "warn"`, `level: "moderate"`); `set_validator_replaces_and_removes`. Unit: `document_value_parse` round-trip of a fixture entry. `ipcPermissions.test.ts` fails until the three commands are listed.
- [ ] **Step 2:** Run `cargo test -p db-mongo -- --include-ignored`, `bun test apps/desktop/src/lib/ipcPermissions.test.ts` → FAIL.
- [ ] **Step 3:** Implement. `apply` reuses the existing `replace` / `delete` code paths (same guard, same messages). `Drop`/`DeleteAll` reuse `drop_collection` / `delete_many({})`.
- [ ] **Step 4:** Re-run; `cargo test -p db-desktop`; clippy clean → PASS.
- [ ] **Step 5: Commit** `feat(mongo): ordered document apply, value parsing, and validators over IPC`

### Task 3: Cell codec seam in the SQL grid (no behaviour change)

**Files:**
- Create: `apps/desktop/src/lib/cellCodec.ts`, `apps/desktop/src/lib/cellCodec.test.ts`
- Modify: `components/TableView/GridRow.tsx`, `TableDataGrid.tsx`, `lib/gridColumnWidths.ts`, `lib/tableFilters.ts` (`applySearch`, `applySort`, `applyTableView`), `lib/filterExpression.ts` (`valueHintsFromRows`), `lib/tableCellActions.ts` (`filterFromCell` value text, `cellClipboardText`)

**Interfaces:**
- Produces:

```ts
export type CellKind = 'text' | 'null' | 'missing' | 'default' | 'bool' | 'json';
export interface CellCodec {
  display(value: unknown, column: ColumnDefinition): { kind: CellKind; text: string };
  editText(value: unknown, column: ColumnDefinition): string;
  /** Throws `CellParseError` with a user message. */
  parse(text: string, column: ColumnDefinition, previous: unknown): unknown;
  equal(a: unknown, b: unknown): boolean;
  isJson(value: unknown, column: ColumnDefinition): boolean;
  searchText(value: unknown): string;
  sortKey(value: unknown): string | number | null;
  filterText(value: unknown): string;
  clipboardText(value: unknown): string;
  /** Extra "Set as" entries beyond Empty/NULL/Default. */
  extraSetActions?(column: ColumnDefinition): { id: string; label: string; value: unknown }[];
}
export class CellParseError extends Error {}
export const sqlCellCodec: CellCodec;
```
- `TableDataGrid` gains `cellCodec?: CellCodec` (default `sqlCellCodec`) and passes it to `GridRow`, width estimation, search/sort, value hints, `filterFromCell`, clipboard, pending-insert rendering, and `handleCellEditSubmit` (parse, then `onUpdateCell` only if `!codec.equal(old, parsed)`; a `CellParseError` keeps the editor open with its message inline). `JsonModal` save goes through the same compare.

- [ ] **Step 1: Failing test** `sqlCellCodec matches legacy grid behaviour` in `cellCodec.test.ts`: table-driven over `null`, `undefined`, `SET_COLUMN_DEFAULT`, `true`, `0`, `'x'`, `{a:1}`, `[1]`, a 200-char string — assert `display` = today's `GridRow` output (`NULL`/`DEFAULT`/`TRUE`/`String`/JSON-preview `slice(0,24)+"..."`), `editText` = today's `String(display ?? "")` rule, `parse` returns the string unchanged, `equal` = `String(a) === String(b)`, `isJson` = non-null object, `clipboardText` = `cellClipboardText`, `filterText` = `stringifyFilterValue`, pending-insert text = `formatCellValue`.
- [ ] **Step 2:** `bun test apps/desktop/src/lib/cellCodec.test.ts` → FAIL.
- [ ] **Step 3:** Implement `sqlCellCodec` by moving the existing expressions (not rewriting them) and route the grid through it. The cell menu's "Set as" submenu appends `codec.extraSetActions?.(column)` entries (gated like the others by `canMutateCell`) that call `onUpdateCell(rowPk, column.name, rawValue, entry.value)`; `sqlCellCodec` has none, so the SQL menu is unchanged.
- [ ] **Step 4:** `bun test apps/desktop/src/lib` and `bun run lint` → PASS; existing grid/filter/cell-action tests unchanged.
- [ ] **Step 5: Commit** `refactor(desktop): route grid cell handling through a cell codec`

### Task 4: MongoDB cell codec and synthetic table

**Files:**
- Create: `lib/document/documentCellCodec.ts`, `lib/document/collectionTable.ts` (+ `.test.ts` each)

**Interfaces:**
- Consumes: `CellCodec` (Task 3); `formatEditable`, `previewText`, `typeLabel` (`docTree.ts`); `convertScalar`, `scalarTypeOf`, `scalarText` (`docEdit.ts`).
- Produces:
  - `MISSING_FIELD` and `REMOVE_FIELD` frozen sentinels; `documentCellCodec: CellCodec` — display: `MISSING_FIELD` → kind `missing`, text `''`; `null` DocValue → `null`; bool → `bool`; object/array → `json` with `previewText`; else `previewText`. `editText` = `scalarText`. `parse(text, column, previous)` = `convertScalar(text, scalarTypeOf(previous) ?? scalarTypeForColumn(column))` (an empty-text edit of a string cell stays an empty string). `equal` compares `formatEditable`. `isJson` = object/array DocValue. `sortKey`: numbers → `Number` for ordering only (never stored), dates → ISO, others → `previewText`. `extraSetActions` → `[{ id: 'remove-field', label: 'Remove field', value: REMOVE_FIELD }]` except on `_id`.
  - `scalarTypeForColumn(column): ScalarType` (`int`→`int32`, `long`→`int64`, `double`, `decimal`→`decimal128`, `bool`, `date`, `objectId`, everything else `string`).
  - `collectionTable(collection: CollectionSchema, pages: DocValue[][], sample: FieldSample | null): { table: TableSchema; rows: Record<string, unknown>[] }` — columns = union of top-level keys over all `pages` then sampler top-level paths, first-seen order, `_id` first with `isPrimary: true`, `isNullable: true` for others; `type` = the single BSON alias seen or `mixed`; rows hold DocValues with `MISSING_FIELD` for absent keys; `table.id = collection.id`, `table.schema = collection.database`, `table.isView = !collectionWritable(collection)`.
  - `filterColumns(table, sample): ColumnDefinition[]` (table columns + nested dotted sampler paths) and `filterTypes(table, sample, pages): Record<string, string[]>`.
- [ ] **Step 1: Failing tests:** `missing is not null` (display kinds differ; `parse` on a missing cell with column type `int` → Int32); `editing int64 stays int64`; `decimal and date round-trip`; `json cells use previewText`; `remove field offered except on _id`; `columns union across pages keeps _id first`; `mixed column type`; `filter columns include nested paths`; `filter types from sampler and pages`.
- [ ] **Step 2:** `bun test apps/desktop/src/lib/document` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(desktop): MongoDB cell codec and synthetic collection table`

### Task 5: Collection tab renders the SQL grid

**Files:**
- Modify: `components/DocumentView/CollectionView.tsx`, `CollectionToolbar.tsx` (shrinks to Grid | JSON, Fields, read-only badge, Advanced), `components/TableView/TableDataGrid.tsx` + `TableToolbar.tsx` (props below), `lib/dialectQuote.ts` / `packages/database/src/mongo.ts` (filter-column quoting), `apps/desktop/src/App.tsx` (`collection_documents` case)
- Test: `lib/document/collectionView.test.ts`, `TableToolbar`-adjacent lib tests

**Interfaces:**
- `TableDataGrid` gains (all optional, SQL default = today): `filterColumns?: ColumnDefinition[]` (filter bar + completions use these instead of `table.columns`); `filterBarHidden?: boolean`; `cellCodec` (Task 3).
- `DocumentEngineMeta` gains `quoteIdent(name: string): string` (double quotes, `"` doubled); `lib/dialectQuote.ts` `ident` uses it when the dialect has no relational module, so `filterExpression` can quote dotted/odd field names.
- `CollectionView` renders `TableDataGrid` with `table`/`rows` from `collectionTable`, `cellCodec={documentCellCodec}`, `pendingModifications={getPending(collection.id)}`, `onLoadRows` → `documentsFind({ …, filters, filterTypes: filterTypes(...), filter: '', projection: '', sort: '' })` (Advanced on → `filters: []`, `filter: rawText`), `matchCount` from `page.total`, `onUpdateCell` → Task 6's staging, `onDeleteSelectedRows` → `stageRowDeletes`, `readOnly` per `collectionWritable`, `toolbarTrailing` = Grid | JSON + Fields + Advanced toggles, `registerMenuScope`. JSON mode renders `DocumentJsonView` for the loaded page.
- Removes from `CollectionView`: the Documents | Indexes switch (indexes move to Task 9), `DocumentList`, `useDocumentEdits`, projection and sort inputs.
- Menu scope: the grid's own scope now handles `edit.find`, `edit.insertRow`, `edit.deleteRows`, `conn.refreshTable`, `file.export`; `CollectionView` keeps only `edit.editDocument` (Task 6). `handlerWiring.test.ts` passes.
- [ ] **Step 1: Failing tests:** `advanced filter replaces grid filters in the request` (pure `findRequestFor(collection, query, advanced)` in `collectionView.ts`); `grid request never carries projection or sort`; `ident quotes document field paths`.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** `bun run test` PASS (incl. `dialectBoundary`, `handlerWiring`, registry tests).
- [ ] **Step 5: Commit** `feat(desktop): open MongoDB collections in the table grid`

### Task 6: Pending Changes for documents

**Files:**
- Create: `lib/document/documentPending.ts`, `lib/document/documentPlan.ts` (+ tests)
- Modify: `packages/shared/src/index.ts` (`PendingModifications.documentOriginals?: Record<string, DocValue>`), `components/PendingChanges/PendingChangesDrawer.tsx`, `App.tsx` (`handleApproveChange`, `handleApproveAllChanges`, collection cell/delete staging), `components/DocumentView/CollectionView.tsx` + `DocumentEditorDrawer.tsx` (Edit Document stages)

**Interfaces:**
- `stageDocumentCell(pending: PendingModifications, row: Record<string, unknown>, columnName: string, oldValue: unknown, newValue: unknown): PendingModifications` — `rowId`/`primaryKeyValue` = `formatEditable(_id)`; on the first update of a row, stores `documentOriginals[rowId]` = the row's full document (from `collectionTable` rows → `DocValue` object in original key order).
- `stageDocumentReplace(pending, original: DocValue, edited: DocValue): PendingModifications` — one update per changed/added top-level field (`REMOVE_FIELD` for removed ones), snapshot as above. Edit Document… parses its text with `documentValueParse` and calls this; `_id` change rejected with the existing message.
- `documentOpsForBundle(bundle: TablePendingBundle, originals: Record<string, DocValue>): { ref: PendingChangeRef; op: DocumentOp }[]` — per updated row: `Replace { original: formatEditable(original), replacement: formatEditable(applyCells(original, cells)) }` where `applyCells` sets existing keys in place, appends new keys in staging order, drops `REMOVE_FIELD` keys; deletes → one `Delete` per row ref; `truncate` → `DeleteAll`; `drop` → `Drop`.
- `documentOpPreview(ns: Namespace, op: DocumentOp): string` — `db.<coll>.replaceOne(<_id filter>, <replacement>)`, `db.<coll>.deleteOne({ _id: … })`, `db.<coll>.deleteMany({})`, `db.<coll>.drop()` (collection names needing quotes use `db.getCollection("…")`).
- `remainingAfterApply(pending, refs: PendingChangeRef[], results: DocumentOpResult[]): { pending: PendingModifications; failure: string | null }` — removes refs whose result is `ok`, keeps the failed one and unattempted ones, prunes their originals.
- `PendingChangesDrawer` gains optional `changePreview?: (bundle, ref) => string | null` and `scriptPreview?: (bundles) => string` (default = today's SQL functions). `App` passes document versions when the current connection's paradigm is `document`, and builds bundles with `collectionTable` schemas for collections.
- `App` approve paths: document paradigm → `documentsApply(connectionId, ns, ops)` per bundle (single change = its op; Approve all = every bundle in drawer order, stopping across bundles at the first failure); then `remainingAfterApply`, toast/drawer error with the failure message (conflict text keeps "Reload"), refresh the collection's rows, `loadSchema` after `Drop`.
- [ ] **Step 1: Failing tests** (`documentPending.test.ts`, `documentPlan.test.ts`): `snapshot taken on first edit only`; `snapshot survives reload` (re-staging after new rows doesn't replace the original); `documentOpsForBundle keeps untouched field types` (Int64/Decimal128/Date text unchanged in replacement); `added field appended, removed field dropped, order kept`; `odd keys survive` (`"10"`, `"2"`, `"a.b"`, `""`); `replace diff from Edit Document`; `preview text per op`; `partial apply keeps the rest staged`; `conflict keeps change staged`.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** `bun run test` PASS; SQL drawer tests unchanged.
- [ ] **Step 5: Commit** `feat(desktop): stage MongoDB edits in Pending Changes`

### Task 7: Insert drawer for documents

**Files:**
- Create: `lib/document/documentInsert.ts` (+ test)
- Modify: `components/TableView/InsertRowDrawer.tsx`, `TableDataGrid.tsx` (pass-through), `CollectionView.tsx`

**Interfaces:**
- `InsertRowDrawer` gains optional `statementFor?: (table, fields, extra: ExtraField[]) => string` (default `insertSqlFor`), `statementLabel?: string` (default `"SQL preview"`), `extraFields?: { types: { value: ScalarType; label: string }[] }` (renders "Add field" rows: name, type select, value), `initialFields?: Record<string, InsertFieldState>`. `TableDataGrid` gains `insertStatementFor?`, `insertStatementLabel?`, `insertExtraFields?`, `insertInitialFields?` passed through.
- `insertDocumentText(columns: ColumnDefinition[], fields: Record<string, InsertFieldState>, extra: ExtraField[]): string` — editable text; `default` mode omits the field (and omits `_id` so the server assigns it); `null` → BSON null; `now` → current Date; values via `convertScalar(text, scalarTypeForColumn(column))`; `ExtraField = { name: string; type: ScalarType; value: string }`.
- `CollectionView` passes these and `onInsertRow(text)` → `documentsInsert` → refresh. Clone (grid row menu + `edit.insertRow` with a single selection is NOT clone; Clone stays a row-menu item) opens the drawer with `initialFields` from the row minus `_id`.
- [ ] **Step 1: Failing tests:** `default mode omits field and _id`; `typed values follow the column type`; `extra fields appended in order`; `clone fields drop _id`.
- [ ] **Step 2–4:** FAIL → implement → `bun run test` PASS (SQL insert tests unchanged).
- [ ] **Step 5: Commit** `feat(desktop): insert MongoDB documents with the Insert Row drawer`

### Task 8: New Collection in the table designer

**Files:**
- Create: `lib/document/validator.ts` (+ test)
- Modify: `components/SchemaView/CreateTableDesigner.tsx`, `App.tsx` (`file.newTable` + sidebar create open the designer tab for document connections; `handleCreateCollection` takes a validator)
- Delete: `components/DocumentView/CreateCollectionModal.tsx` and its App state/modal-gate entry

**Interfaces:**
- `ValidatorField = { name: string; bsonType: string; required: boolean }`; `MONGO_FIELD_TYPES` (label/value list: string, int, long, double, decimal, bool, date, objectId, object, array); `validatorFromFields(fields: ValidatorField[], reject: boolean): CollectionValidator | null` (empty → `null`; else `$jsonSchema` `{ bsonType: "object", required: [...], properties: { name: { bsonType } } }` as editable text, level `"moderate"`, action `reject ? "error" : "warn"`); `fieldsFromValidator(v: CollectionValidator | null): { fields: ValidatorField[]; reject: boolean } | null` (`null` when the validator isn't that simple shape).
- `CreateTableDesigner` gains `collectionMode?: { databases: string[]; onCreate(database: string, name: string, validator: CollectionValidator | null): Promise<{ error?: string }> }`: database select (existing + "New database…"), name, Fields rows (name, type from `MONGO_FIELD_TYPES`, required), "Reject documents that break these rules" checkbox, existing name validation via `validateCollectionName`/`validateDatabaseName`. SQL mode unchanged.
- [ ] **Step 1: Failing tests:** `empty fields → plain collection`; `fields → $jsonSchema with required`; `reject flag → error action`; `fieldsFromValidator round-trips`; `non-simple validator → null`.
- [ ] **Step 2–4:** FAIL → implement → `bun run test` PASS.
- [ ] **Step 5: Commit** `feat(desktop): create MongoDB collections in the table designer`

### Task 9: Collection Structure view

**Files:**
- Create: `components/DocumentView/CollectionStructure.tsx`
- Modify: `App.tsx` (`schema_designer` case renders `CollectionStructure` when `findCollection(tab.tableId)`; `handleSelectCollectionStructure`; `file.newIndex` on a collection opens Structure + index drawer like `handleNewIndex`), `components/tableManagementMenu.tsx` (`collectionMenuItems` gains "Edit Collection" → Structure, with the same hint as "Edit Table"), `components/DocumentView/DocumentIndexDrawer.tsx` (same layout/sections as `SchemaView/IndexDrawer.tsx`), `lib/schemaQueue.ts` (`StagedSchemaChange.document?: DocumentSchemaOp`), `PendingChangesDrawer.tsx` + `App.handleApproveSchemaChange` (document schema ops apply via IPC)
- Delete: `components/DocumentView/CollectionIndexes.tsx`, `DropDocumentIndexModal.tsx` if superseded (drop now stages through a confirm modal shaped like `DropIndexModal`)
- Test: `tableManagementMenu.test.ts`, `schemaQueue` tests, `lib/document` tests

**Interfaces:**
- `DocumentSchemaOp = { kind: 'dropIndex'; ns: Namespace; name: string } | { kind: 'setValidator'; ns: Namespace; validator: CollectionValidator | null }`. Staged with `objectKind: 'index'` (key `indexChangeKey`) or `'table'` (key `validatorChangeKey(collection)` = `validator:<db>.<coll>`, exported from `lib/schemaQueue.ts` beside `indexChangeKey`), `sql` = shell preview (`db.<coll>.dropIndex("<name>")` / `db.runCommand({ collMod: … })`), `transactional: false`. `applyAllScripts` ignores entries with `document`; `App` applies them via `collectionIndexDrop` / `collectionSetValidator`, then `loadSchema`.
- `CollectionStructure` props: `{ connectionId; collection: CollectionSchema; capabilities: DocumentCapabilities; keyKinds; newIndexRequested?; onNewIndexRequestHandled?; onStage(change: StagedSchemaChange); stagedKeys?: ReadonlySet<string>; onSchemaChanged() }`. Sections, laid out like `TableSchemaDesigner` tabs: Fields (sampler: path, types with share, presence %; read-only), Validation rules (Task 8's field rows + reject checkbox; Save stages `setValidator`; non-simple validator → read-only editable text with "Edit as JSON" that stages the parsed text), Indexes (list styled like the SQL indexes tab; New Index → drawer, runs immediately; Drop → confirm (type the name) → stages `dropIndex`; no Drop on `_id_`; hidden when `!collectionIndexesManageable`).
- [ ] **Step 1: Failing tests:** `edit collection item opens structure`; `validator change staged with collMod preview`; `index drop staged not executed`; `applyAllScripts skips document schema ops`.
- [ ] **Step 2–4:** FAIL → implement → `bun run test` PASS.
- [ ] **Step 5: Commit** `feat(desktop): collection Structure view with staged index and validation changes`

### Task 10: Editor colors and completion

**Files:**
- Modify: `lib/sqlSyntaxTheme.ts`, `lib/document/shellComplete.ts`, `components/DocumentView/DocumentCodeEditor.tsx`, `ShellInput.tsx`, `DocumentQueryTab.tsx`
- Create: `lib/document/shellHighlight.ts` (+ test)

**Interfaces:**
- `sqlSyntaxTheme.ts` exports `SYNTAX_RULES` (today's list, unchanged) with `sqlHighlightStyle = HighlightStyle.define(SYNTAX_RULES)` and `documentHighlightStyle = HighlightStyle.define([...SYNTAX_RULES, { tag: t.propertyName, color: 'var(--syntax-type)' }, { tag: [t.function(t.variableName), t.function(t.propertyName)], color: 'var(--syntax-function)' }, { tag: t.regexp, color: 'var(--syntax-string)' }, { tag: t.definition(t.variableName), color: 'var(--syntax-function)' }])`. SQL editors keep `sqlHighlightStyle`.
- `shellHighlight.ts`: `shellTokenMarks(text: string): { from: number; to: number; cls: 'keyword' | 'function' | 'type' }[]` — `$`-prefixed object keys → keyword; `db` → keyword; method names after `db.<coll>.` and cursor methods → function; helpers `ObjectId`, `ISODate`, `NumberLong`, `NumberInt`, `NumberDecimal`, `UUID`, `Timestamp`, `MinKey`, `MaxKey` → type; skips strings/comments. Applied as a CodeMirror `ViewPlugin` decoration with classes mapped to the same `--syntax-*` variables.
- `ShellCompletion` gains `detail?: string; boost?: number`; `ShellCompletionContext.fields` becomes `{ path: string; types: string[] }[]`. Completions: collections `detail: 'collection'` boost 5; methods `detail` = signature hint (e.g. `find(filter, projection)`) boost 4; fields `detail` = types joined by ` | ` boost 10; operators `detail` = short meaning (`$gt` → `greater than`) boost 3; aggregation stages inside `aggregate([ { … } ])`; snippets `find({})`, `aggregate([])`, `updateOne({}, { $set: {} })`, `insertOne({})`, `countDocuments({})` with `type: 'keyword'`, `detail: 'snippet'`, caret placed inside braces. Ranking: boost desc, then prefix tier as `sqlComplete.finish()`; exact matches dropped.
- `DocumentCodeEditor` and `ShellInput` (Advanced filter) pass `detail`, `boost`, use `documentHighlightStyle` and the mark plugin; `ShellInput` gains completion (fields + operators only).
- [ ] **Step 1: Failing tests:** `shellTokenMarks colors operators, db, methods, helpers`; `marks skip strings and comments`; `completions carry detail and boost`; `field completion shows types`; `aggregation stage completion`; `snippet places caret inside braces`; `sqlHighlightStyle rules unchanged` (SYNTAX_RULES length/tags equal the old list).
- [ ] **Step 2–4:** FAIL → implement → `bun run test` PASS (incl. `codemirrorInstances.test.ts`).
- [ ] **Step 5: Commit** `feat(desktop): full syntax colors and richer completion for the MongoDB editor`

### Task 11: Remove the old document UI; docs; full verification

**Files:**
- Delete: `components/DocumentView/DocumentList.tsx`, `DocumentTree.tsx`, `useDocumentEdits.ts`, `lib/document/documentEdits.ts` (keep `isConflictError`, `idFilter`, `cloneText`, `deletePrompt` by moving them into `documentPlan.ts`/`documentPending.ts` if still used), the `documentEditsByTab` App state, and any now-unused helpers in `lib/document/collectionView.ts` (selection by `_id`, paging helpers) with their tests
- Modify: `docs/superpowers/specs/2026-11-17-mongodb-multi-paradigm-design.md` parity matrix (Pending Changes now implemented; ordered non-transactional apply; IS NULL semantics; validation rules; Structure view; projection is UI-only), `docs/adding-a-database.md` (cell codec / change preview seams), `CHANGELOG.md` `[Unreleased]` (users: MongoDB collections now use the same grid, Pending Changes, filter bar, table designer, and Structure view; better editor colors and suggestions), `bun run changelog:generate`
- [ ] **Step 1:** Delete files; `bun run lint` shows no dangling imports; grep shows no references to removed symbols.
- [ ] **Step 2:** Verification: `bun run test`; `cargo test -p db-desktop`; `cargo test -p db-core -p db-mongo`; `docker compose up -d --wait mongo && cargo test -p db-mongo -- --include-ignored`; `cargo clippy -p db-mongo -p db-core -p db-desktop --all-targets`; `cargo fmt --all -- --check`. Expected: all green, 0 failures, no clippy warnings.
- [ ] **Step 3: Commit** `chore(desktop): remove the document tree UI; document the SQL-parity MongoDB screens`
