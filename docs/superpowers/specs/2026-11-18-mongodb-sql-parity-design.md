# MongoDB that works like the rest of Bizzi DB

Follow-up to `2026-11-17-mongodb-multi-paradigm-design.md` (PR #39). The engine, IPC, and safety work from that design stay. This design replaces the MongoDB *screens*.

## Why

The first MongoDB UI was built as a separate "native document" experience: a document tree, immediate saves, three raw `{ … }` boxes for filter / sort / projection, and its own create and index forms. Using it, the product owner found it felt like a different application. Someone who knows Bizzi DB from PostgreSQL should open a MongoDB collection and already know how everything works. Ease of use for that person is the goal; "native to documents" is no longer a goal where it conflicts with that.

Three complaints drive this:

1. Everything is different: no Pending Changes drawer, no table-style create, no SQL-style index drawer.
2. The MongoDB editor's colors and autocomplete are worse than PostgreSQL's.
3. Filter, sort, and projection feel manual and unguided.

## Goals

- A MongoDB collection opens in the same `TableDataGrid` as a SQL table, with a **Grid | JSON** switch in the toolbar (decided).
- Cell edits, deletes, and table actions on MongoDB stage in the **same Pending Changes drawer** and apply or discard together, like SQL.
- Insert uses the **same Insert Row drawer**, with the same timing as SQL (it runs immediately, as SQL inserts do today).
- Filtering uses the **same smart filter bar** as SQL (`age > 30 AND name LIKE 'Ad%'`) with suggestions for field names (including nested paths), operators, and values. The app translates it to a MongoDB filter. Raw shell-syntax filter stays available behind an "Advanced" switch.
- Sorting is by **clicking column headers**, exactly as the SQL grid does it (today the SQL grid sorts the loaded page; MongoDB does the same).
- Projection goes away as a text box: the **Columns menu** hides fields in the grid, exactly as it does for SQL tables. Documents are always fetched whole (see §3 for why).
- **New Collection…** opens a designer laid out like New Table: database, name, and optional fields (name, type, required). Fields become a validation schema; empty fields means a plain collection.
- A collection gets a **Structure** view, twin of the table's: fields found in the data (types seen, how often present), validation rules (editable, staged like SQL column changes), and the indexes list. New Index uses the same drawer layout and list as SQL; index drops are staged in Pending Changes like SQL index drops.
- The MongoDB query editor uses the **same color palette** as the SQL editor, with every token class colored, and **autocomplete as good as SQL's**: ranked, with type details, context-aware, with snippets.

## Non-goals

- Server-side sort for SQL or MongoDB. Both grids sort the loaded page; changing that is separate work.
- Multi-document transactions. Apply runs operations in order (see Pending Changes). Using a transaction when the server is a replica set is a possible later improvement.
- Flattening nested objects into dotted columns in the grid. Nested values are JSON cells.
- Any change to how PostgreSQL, MySQL, or SQL Server look or behave.
- A visual aggregation-pipeline builder.

## Anti-goals (would be a failure even if it works)

- A second copy of the grid, drawer, filter bar, or designer for MongoDB. One component, with seams.
- Any regression in SQL screens.
- Losing a field's BSON type or key order on save, or overwriting a concurrent change (the four Review Focus risks from the first design still hold).
- Shared UI branching on an engine name (`dialectBoundary.test.ts`). Branch on paradigm, capability flags, or a per-engine module.

## Constraints

- Everything in `CLAUDE.md`, `AGENTS.md`, `.claude/rules/*` (TDD, menus and shortcuts, modal gate, comments, no `innerHTML`, no store).
- Documents still cross IPC as `DocValue` (typed, ordered, numbers as strings). Edits still travel as editable text parsed in Rust. The whole-document save guard (`{ _id, $expr: { $eq: ["$$ROOT", { $literal: original }] } }`, simple collation) stays.
- `TableDataGrid.tsx` (1,500 lines) and `PendingChangesDrawer.tsx` (770 lines) are shared and large. Changes are narrow seams with SQL regression tests, not a restructure.
- Standalone MongoDB has no multi-document transactions.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Feed MongoDB into the SQL components through narrow, tested seams (cell codec, change plan, filter translator, designer modes). | Maximum sameness; future grid work reaches MongoDB for free. Cost: careful edits inside shared components, guarded by SQL tests. |
| B | Rebuild MongoDB screens to look like the SQL ones, keeping separate components. | Zero SQL risk, but the two drift apart again — the problem being fixed. |
| C | First generalise grid and drawer into an engine-neutral core with SQL and MongoDB plug-ins. | Cleanest long term; large refactor of SQL screens before any MongoDB benefit, against project rules. |

The product owner picked **A**.

## The design

### 1. Collection tab = `TableDataGrid`

- `CollectionView` keeps the tab shell, toolbar extras (Grid | JSON, read-only badge, Fields sampler), and data loading, and renders `TableDataGrid` in Grid mode. JSON mode renders the existing read-only `DocumentJsonView` for the page.
- **Synthetic table schema.** `lib/document/collectionTable.ts` builds a `TableSchema` from the `CollectionSchema` plus the loaded page: one `ColumnDefinition` per top-level field in first-seen order, `_id` first and `isPrimary: true`. A column's `type` is the field's BSON type alias when every loaded value agrees (`objectId`, `string`, `int`, `long`, `double`, `decimal`, `date`, `bool`, `object`, `array`, `binData`, …) and `mixed` otherwise. Nested objects and arrays are JSON-typed columns.
- **Rows** carry `DocValue` cells keyed by field name. A field absent from a document is a distinct "missing" cell (shown empty and muted), not `null`.
- **Cell codec seam.** The grid stops assuming SQL values in the few places that matter: display text, edit text, parse edited text back to a value, "is this a JSON cell", and filter-from-cell. It gets these from a per-engine cell codec selected by paradigm. The SQL codec is today's behaviour, extracted unchanged. The MongoDB codec uses `formatEditable`, `previewText`, `typeLabel`, and `convertScalar`: an edited Int64 stays Int64; a JSON cell opens the existing JSON cell editor and is parsed as editable text.
- Editing a missing cell adds the field (at the end of the document). Setting a cell to the grid's existing "Set NULL" stores BSON null. A new "Remove field" cell action (MongoDB codec only, via a capability flag) stages removing the field.
- Read-only kinds (views; time-series per the existing `collectionWritable` rule) disable editing, insert, and delete exactly as today.
- Header-click sort, search, column widths, windowing, selection, keyboard and menu scopes are the grid's own. `edit.find`, `edit.insertRow`, `edit.deleteRows`, `conn.refreshTable`, `file.export` keep their labels and rules from PR #39.

### 2. Pending Changes for documents

- Cell edits, deletes, and table actions stage into the same per-table `PendingModifications` (keyed by the collection's tab/table id) that SQL uses. `primaryKeyValue` is the document's `_id` as editable text.
- `lib/document/documentPlan.ts` turns a collection's pending bundle into an ordered list of document operations:
  - one **replace** per edited document: the original plus all its staged cell edits applied (set / add / remove field, preserving order), sent with that original for the whole-document guard. The original is a snapshot taken when the first edit to that document is staged (the whole document, since pages are never projected), stored with the pending bundle. So a staged edit survives paging and refresh as a SQL one does, and a change someone else makes between staging and apply is caught as a conflict;
  - **delete** by `_id` list;
  - **truncate** → `deleteMany({})`; **drop** → drop collection.
- The drawer preview shows each operation as shell text (`db.users.replaceOne({ _id: … }, …)`) where SQL shows SQL. The preview text comes from the same per-engine seam.
- **Apply** sends the list through one new IPC command `documents_apply({ connectionId, ns, ops })` → per-op results. It runs in order and stops at the first failure. Operations that succeeded are removed from staging; the failed one and everything after stay staged; the drawer shows which succeeded and the failure message (the conflict message offers Reload as today). No transaction.
- Discard, commit/discard commands, the change count, the confirmation arming, and the modal gate are the drawer's own, unchanged.

### 3. Filter bar, sort, columns

- The grid's `FilterExpressionInput` and `lib/filterExpression.ts` are used as-is, with the column list = top-level fields plus nested dotted paths from the field sampler (`address.city`). Value hints come from loaded rows as today.
- `FilterClause[]` travels to the server unchanged. `documents_find` accepts `filters: FilterClause[]` (and keeps the raw shell `filter` text for Advanced mode). `crates/mongo/src/filter.rs` translates, mirroring `crates/*/src/filter.rs`:
  - `=`, `!=`, `>`, `<`, `>=`, `<=` → `$eq`/`$ne`/`$gt`/`$lt`/`$gte`/`$lte`;
  - `LIKE` → anchored regex (`%` → `.*`, `_` → `.`, everything else escaped); `ILIKE` → the same with `i`;
  - `IN` → `$in`; `IS NULL` → `{ field: null }` (matches null and missing — MongoDB's own meaning, stated in the parity matrix); `IS NOT NULL` → `{ $ne: null }`;
  - clauses combine with `$and`.
  - **Value typing:** each clause carries the list of BSON types seen for that field (top-level fields from the synthetic schema, dotted paths such as `address.city` from the sampler; same rule for both). Rust builds one candidate value per type the text can be read as: any numeric type (`int`, `long`, `double`, `decimal`) → one number candidate (MongoDB compares numbers across numeric types), `objectId` from 24 hex, `date` from ISO, `bool` from `true`/`false`, `string` always. One candidate → a plain condition; several → `$or` of the same condition per candidate, so `price > 5` on a field holding both `10` and `"9.99"` still matches the numeric documents instead of silently matching nothing. A field with no recorded types is treated as `string` plus number-if-numeric. The text alone never invents a type the field has not shown.
- An **Advanced** toggle in the filter area swaps the bar for the existing shell-syntax `ShellInput` (raw filter). Only one of the two applies at a time.
- Sort: header click, page-local, as SQL. The raw sort box is removed.
- Projection: the grid's Columns menu hides columns in the UI only, as it does for SQL. The find request never carries a projection. A partial document would break the whole-document save guard (every edit would look like a conflict) or, with a looser guard, a save would delete the hidden fields; JSON mode and Edit Document… would also show partial documents. The raw projection box is removed.
- The column list is the union of top-level fields seen in every page loaded in this tab plus the sampler's top-level fields, so a column never disappears because the current page lacks it, and the Columns menu can always show it again.

### 4. Insert

- Insert Row uses the same `InsertRowDrawer` with the synthetic columns, plus "Add field" for fields not seen yet and a type select per field (MongoDB codec types). It builds editable text and calls `documents_insert` immediately, as SQL inserts run immediately. Clone opens the drawer prefilled from the selected document (without `_id`).
- Edit Document… (⌘⌥E) stays: it opens the existing JSON editor drawer on the whole document, and its save stages a replace into Pending Changes instead of saving immediately.

### 5. New Collection designer

- `file.newTable` on a MongoDB connection opens the same `CreateTableDesigner` layout in a document mode: Database (existing databases or new) and Name at the top; an optional Fields grid with name, type (MongoDB types), required; a "Reject documents that break these rules" checkbox (off = `validationAction: "warn"`, on = `"error"`).
- Empty Fields → plain collection. Fields → a `$jsonSchema` validator (`bsonType` per field; `required` list), `validationLevel: "moderate"`. Created immediately (new objects run immediately), schema refresh forced, tab opened.
- `collection_create` gains an optional validator payload.

### 6. Structure view

- Each collection tab gets a Structure view, reachable the way the SQL table's schema designer is, laid out like it:
  - **Fields found in the data** (sampler): path, types seen with share, presence %. Read-only.
  - **Validation rules**: the same field grid as the create designer, loaded from the collection's validator (when it is a simple `$jsonSchema` this designer produced or can read; otherwise shown as read-only JSON with an "Edit as JSON" option). Changes stage as a schema change (`collMod`) in Pending Changes, like SQL column alters.
  - **Indexes**: the same list style as SQL. New Index opens a drawer with the SQL `IndexDrawer` layout and the MongoDB options (keys with direction or text/2dsphere/hashed, unique, sparse, hidden, TTL, partial filter), using the existing validation rules. Creating runs immediately (like SQL new objects); dropping stages in Pending Changes (like SQL index drops). `_id_` cannot be dropped.
- The current Documents | Indexes switch inside the tab is replaced by this.

### 7. Query editor quality

- One shared highlight style: the SQL `HighlightStyle` gains the token classes JavaScript produces (property names, variable names, function calls, regex, definitions) mapped onto the existing `--syntax-*` variables, so SQL is unchanged and the MongoDB editor gets full color. A small MongoDB decoration layer colors `$` operator keys as keywords, `db` and method names as functions, and helpers (`ObjectId`, `ISODate`, `NumberLong`, …) as types.
- Autocomplete matches the SQL completer's quality: ranked results with a type/detail label; field names with their sampled types; collection names after `db.`; methods after `db.<coll>.`; cursor methods after `find(…)`; query/update operators inside `{ }` by position; aggregation stages inside `aggregate([ { … } ])`; snippets for `find({})`, `aggregate([])`, `updateOne({}, { $set: {} })`, `insertOne({})`. It only offers what the Rust shell parser accepts.

### 8. What is removed

`DocumentList`, `DocumentTree`, the tree context menu, the per-document edit bar, `useDocumentEdits` and `lib/document/documentEdits.ts` (immediate-save edit state), the raw sort and projection boxes, and the old index section. Their tests go with them. `docEdit.ts` operations, `formatEditable`, `convertScalar`, the conflict detection, and the field sampler are reused.

## Decided by the product owner

- Approach A.
- Collections open in the SQL grid with a Grid | JSON toggle.
- Make it easy to use for people who know the SQL side; the builder is free to decide the rest within this design.

## Calls made in this design (the product owner can overrule)

- Inserts run immediately (SQL parity); edits, deletes, and table actions stage.
- Apply stops at the first failure and keeps the rest staged; no transaction.
- `IS NULL` matches missing fields too (MongoDB semantics).
- Validation rules default to warn, not reject.
- Advanced raw filter kept behind a toggle; raw sort and projection boxes removed.
- Nested values are JSON cells, not flattened columns.
- Hiding columns is UI-only; documents are always fetched whole (keeps saves safe and JSON mode complete).
- The save guard's original is snapshotted when an edit is first staged, not re-read at apply time.
- Filter values are typed from the types the field has actually held; mixed fields get an `$or` across the readings that fit.

## Left to the builder

- The exact shape of the cell-codec and change-plan seams, and which grid internals they touch, as long as SQL behaviour is unchanged and tested.
- File split inside `lib/document/` and `components/DocumentView/`.
- How the Structure view is reached, matching how the SQL schema designer is reached today.
- Whether the drawer preview groups document operations per collection the way it groups SQL per table (it should look the same).
