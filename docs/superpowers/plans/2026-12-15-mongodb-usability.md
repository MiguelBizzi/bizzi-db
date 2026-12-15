# MongoDB Usability Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the MongoDB bugs found in testing and add what MongoDB users expect, inside the existing Bizzi DB screens.

**Architecture:** Changes stay in `lib/document/`, the MongoDB cell codec and `crates/mongo`, reaching the shared grid through narrow optional props. A missing prop keeps SQL behaviour.

**Tech Stack:** React 19, TypeScript, Bun test, Tauri 2, Rust (`db-mongo`).

**Spec:** `docs/superpowers/specs/2026-12-15-mongodb-usability-design.md`

**Order:** Tasks 1–4 are bug fixes and can ship alone. Tasks 5–11 are usability. Tasks 7, 8 and 9 use `formatShell` from Task 1.

## Global Constraints

- Branch `worktree-mongodb-multi-paradigm`; paths below are from the repo root. `D = apps/desktop/src`.
- No second grid, filter bar, drawer or store. Shared UI never branches on an engine name (`dialectBoundary.test.ts`).
- SQL behaviour is unchanged: a new grid or codec member is optional.
- Test first; `foo.ts` → `foo.test.ts`. Run `bun run test` before each commit; `bun run test:all` for Tasks 2 and 9.
- A new user action needs: `D/lib/commands/registry.ts`, `menuModel.ts`, a handler, `shortcutLabel(id)` where shown, and the updated lists in `registry.test.ts` / `menuModel.test.ts`.
- A new IPC command goes in `apps/desktop/src-tauri/permissions/app.toml`.
- User-visible change → one line under `## [Unreleased]` in `CHANGELOG.md`.
- Commits are signed off by the hook; no attribution trailers.

## Review Focus

- A document with keys `t`, `a.b` or `""` (`shop.odd_keys`): editing or expanding must not change other keys. Tests in Tasks 1 and 6.
- `Double(5)`, `Int32(5)`, `Int64(5)` saved from the nested editor keep their types. Test in Task 1.
- A string field whose text is literally `ObjectId('…')` must still be findable. Test in Task 2.
- Editing `address.city` when `address` is missing creates the object; when `address` is a string it is refused. Test in Task 6.
- `IN (ObjectId('a…'), ObjectId('b…'))` parses as two items. Test in Task 2.

---

### Task 1: Nested values open as a document, not wire format (B1, B3)

**Files:**
- Modify: `D/lib/document/docTree.ts`, `D/lib/cellCodec.ts`, `D/lib/document/documentCellCodec.ts`, `D/components/TableView/JsonModal.tsx`, `D/components/TableView/TableDataGrid.tsx`
- Test: `D/lib/document/docTree.test.ts`, `D/lib/document/documentCellCodec.test.ts`

**Interfaces — Produces:**
- `formatShell(v: DocValue): string` — `formatEditable`'s layout, with `ObjectId("…")`, `ISODate("…")`, `NumberLong("…")`, `NumberDecimal("…")`. `formatEditable` itself does not change (the replace guard depends on it).
- `CellCodec.json?: { text(value: unknown): string; parse(text: string): Promise<unknown> }`
- `JsonModal` prop `codec?: CellCodec['json']`; absent keeps `JSON.stringify` / `JSON.parse`.

- [ ] **Step 1: Failing tests**

```ts
test('formatShell writes BSON types as shell helpers', () => {
  expect(formatShell({ t: 'objectId', v: '65a000000000000000000001' })).toBe('ObjectId("65a000000000000000000001")');
  expect(formatShell({ t: 'int64', v: '5' })).toBe('NumberLong("5")');
  expect(formatShell({ t: 'int32', v: '5' })).toBe('5');
  expect(formatShell({ t: 'double', v: '5.0' })).toBe('5.0');
});

test('the nested editor shows the document, never the wire shape', () => {
  const address: DocValue = { t: 'object', entries: [['t', { t: 'string', v: 'x' }], ['a.b', { t: 'int64', v: '2' }]] };
  expect(documentCellCodec.json!.text(address)).toBe('{\n  "t": "x",\n  "a.b": NumberLong("2")\n}');
});

test('a plain object is never turned into "[object Object]"', () => {
  expect(() => cellDocValue({ city: 'Porto' })).toThrow();
});
```

Add the same types to the Rust round trip: in `crates/mongo/src/shell.rs` tests, `parse_value` of `5.0`, `5`, `NumberLong("5")` yields `Double`, `Int32`, `Int64`.

- [ ] **Step 2:** `cd apps/desktop && bun test src/lib/document` → FAIL (`formatShell` not exported).
- [ ] **Step 3:** Implement. `json.parse` is `documentValueParse` from `@db/core`. `cellDocValue` throws `CellParseError` for an object without a known `t`. In `JsonModal`, `handleSave` awaits `codec.parse` and shows its message with `invokeErrorMessage`; title stays, "JSON Inspector" reads "Value — {column}" when a codec is given. Add `spellCheck={false} autoCorrect="off" autoCapitalize="off"` to the textarea. `TableDataGrid` passes `cellCodec.json`.
- [ ] **Step 4:** `bun run test` → PASS. In the app: double-click `address`, type `{ "city": "Porto" }`, Update; Pending Changes shows `"city": "Porto"` as an object, and the typed quotes stay straight.
- [ ] **Step 5:** Changelog line; `git commit -m "fix(desktop): edit nested MongoDB values as documents"`.

### Task 2: Typed literals in the filter bar (B2)

**Files:** Modify `crates/mongo/src/filter.rs`, `D/lib/filterExpression.ts`. Test: same module (Rust), `filterExpression.test.ts`.

**Interfaces — Produces:** `fn candidates(text: &str, aliases: &[String]) -> Result<Vec<Bson>, String>`. A value shaped `ObjectId(…)`, `ISODate(…)`, `NumberInt(…)`, `NumberLong(…)`, `NumberDecimal(…)` or `UUID(…)` is read with `shell::parse_value`; if `aliases` contains `string`, the raw text is a second candidate.

- [ ] **Step 1: Failing tests** (Rust): `object_id_helper_matches_an_object_id` (`_id = ObjectId('65a000000000000000000002')` → `{ _id: ObjectId(…) }`), `iso_date_helper_is_a_date`, `helper_text_on_a_string_field_matches_both`, `broken_helper_is_an_error` (`ObjectId('zz')` → `Err` containing `24 hex`).
  (TS): `parseFilterExpression("_id IN (ObjectId('a'), ObjectId('b'))", ['_id'])` gives one clause with value `ObjectId('a'), ObjectId('b')`; `name IN (a), b` behaves as before.
- [ ] **Step 2:** `cargo test -p db-mongo filter` and `bun test src/lib/filterExpression.test.ts` → FAIL.
- [ ] **Step 3:** Implement. `readItemList` skips to the matching `)` only after one of the six helper names; other parentheses parse as today. The Rust `IN` split uses the same rule.
- [ ] **Step 4:** `bun run test:all` → PASS.
- [ ] **Step 5:** Changelog; `git commit -m "fix(mongo): accept ObjectId and ISODate in the filter bar"`.

### Task 3: A field click adds it to the filter (B4)

**Files:** Modify `D/lib/filterExpression.ts`, `D/components/TableView/TableDataGrid.tsx`, `TableToolbar.tsx`, `D/components/DocumentView/CollectionView.tsx`. Test: `filterExpression.test.ts`.

**Interfaces — Produces:** `startCondition(draft: string, column: string, dialect: DatabaseDialect): string`; grid prop `filterDraftRequest?: { column: string; revision: number }` (opens the filter bar, sets the draft, focuses at the end).

- [ ] **Step 1: Failing tests:** `startCondition('', 'address.city', d)` → `'address.city = '`; `startCondition('age > 30', 'name', d)` → `'age > 30 AND name = '`; a column with a space is quoted and the result parses once a value is appended.
- [ ] **Step 2:** `bun test src/lib/filterExpression.test.ts` → FAIL.
- [ ] **Step 3:** Implement; `pickPath` uses the prop when Advanced is off and no longer copies.
- [ ] **Step 4:** `bun run test` → PASS; in the app, clicking `address.city` fills the bar.
- [ ] **Step 5:** `git commit -m "fix(desktop): add a clicked field to the MongoDB filter bar"`.

### Task 4: MongoDB words (B5)

**Files:** Create `D/lib/vocabulary.ts`, `vocabulary.test.ts`. Modify `WorkspaceEmptyState.tsx`, `ConnectionPicker.tsx`, `TableToolbar.tsx`, `InsertRowDrawer.tsx`, and the grid/`App.tsx` call sites that pass the paradigm.

**Interfaces — Produces:** `workspaceCopy(paradigm: 'relational' | 'document'): { open: string; query: string; insert: string; insertTitle: string }`, using the paradigm type the engine registry already exports.

- [ ] **Step 1: Failing test:** document → `Open a collection from the sidebar`, `Write a query in a new query tab`, `Add Document`, `Insert document`; relational → today's four strings exactly.
- [ ] **Step 2:** `bun test src/lib/vocabulary.test.ts` → FAIL.
- [ ] **Step 3:** Implement and wire. The empty connection list reads `Save a database connection to browse your data and run queries.`
- [ ] **Step 4:** `bun run test` → PASS.
- [ ] **Step 5:** `git commit -m "fix(desktop): use document wording for MongoDB"`.

### Task 5: Readable cells (U1, U3)

**Files:** Modify `D/lib/document/docTree.ts`, `documentCellCodec.ts`. Test: both test files.

**Interfaces — Produces:** `inlinePreview(v: DocValue, max = 60): string`. `previewText` is unchanged (result tree uses it).

- [ ] **Step 1: Failing tests:** object → `{ street: "10 Main Street", city: "Lisbon", … }` within `max`; array → `["beta", "newsletter"]`; nested object inside → `{…}`; empty → `{}` / `[]`. Codec `display`: string in a `string` column → `Ada Lovelace`; in a `mixed` column → `"thirty-one"`; empty string → `""`; newlines collapse to one space.
- [ ] **Step 2:** `bun test src/lib/document` → FAIL.
- [ ] **Step 3:** Implement; `display(value, column)` uses the column type. Update the existing `display` expectations.
- [ ] **Step 4:** `bun run test` → PASS.
- [ ] **Step 5:** Changelog; `git commit -m "feat(desktop): preview nested MongoDB values in the grid"`.

### Task 6: Expand Field into columns (U2)

**Files:** Modify `D/lib/document/collectionTable.ts`, `documentPlan.ts`, `CollectionView.tsx`, `TableDataGrid.tsx`, `App.tsx` and the command files. Test: `collectionTable.test.ts`, `documentPlan.test.ts`.

**Interfaces — Produces:**
- `collectionTable(collection, seen, documents, sample, expanded: ReadonlySet<string> = new Set())` — an expanded object column is replaced by `parent.child` columns (from loaded documents and the sample, any depth when the child is expanded too). A child whose dotted name is also a literal top-level key is not expanded.
- `applyCells` writes a dotted `columnName` into the nested object, unless the document has that literal top-level key.
- Grid props `columnActions?: (column: ColumnDefinition) => { id: string; label: string; hint?: string; onSelect(): void }[]` (header and cell menus) and `onActiveColumnChange?: (column: string | null) => void`.
- Command `view.toggleFieldExpansion`, label `Expand or Collapse Field`, `CmdOrCtrl+Alt+X`, View menu, enabled when the focused collection grid's active column is an object or a child of an expanded one (new `CommandContext.fieldExpandable`).

- [ ] **Step 1: Failing tests:** expanding `address` yields `address.street`, `address.city`, … in place of `address`, with `MISSING_FIELD` where absent; `odd_keys` with literal `a.b` and object `a` keeps the literal column once; `applyCells` on `address.city` keeps sibling order, creates `address` when missing, throws `DocEditError` when `address` is a string, and writes a literal `a.b` key as before; `REMOVE_FIELD` on a child removes only the child. Command `enabled` cases.
- [ ] **Step 2:** `bun test src/lib` → FAIL.
- [ ] **Step 3:** Implement. Expanded set is `useState` in `CollectionView`.
- [ ] **Step 4:** `bun run test` → PASS; in the app expand `address`, edit `city`, and check the Pending Changes preview replaces only that value; sort and Hide Columns work on the child.
- [ ] **Step 5:** Changelog; `git commit -m "feat(desktop): expand nested MongoDB fields into columns"`.

### Task 7: Shell notation in JSON view, Copy Document (U4, U7)

**Files:** Modify `DocumentJsonView.tsx`, `CollectionView.tsx`, `App.tsx`, command files. Test: command tests.

**Interfaces:** Consumes `formatShell`, `rowDocument`, `columnActions`. Produces command `edit.copyDocument`, `Copy Document`, `CmdOrCtrl+Alt+C`, enabled with exactly one selected document or an active row.

- [ ] **Step 1: Failing tests:** `enabled` cases and menu lists for `edit.copyDocument`.
- [ ] **Step 2:** `bun test src/lib/commands` → FAIL.
- [ ] **Step 3:** Implement: JSON view maps `formatShell`; copy writes `formatShell(rowDocument(row))` and toasts `Copied document`.
- [ ] **Step 4:** `bun run test` → PASS.
- [ ] **Step 5:** Changelog; `git commit -m "feat(desktop): show and copy MongoDB documents in shell notation"`.

### Task 8: Advanced filter with room, prefilled and copyable (U5)

**Files:** Create `D/lib/document/findCommand.ts`, `findCommand.test.ts`. Modify `crates/mongo/src/filter.rs`, `lib.rs` (Tauri), `permissions/app.toml`, `packages/core/src/documents.ts`, `CollectionToolbar.tsx`, `CollectionView.tsx`, `TableDataGrid.tsx`, command files.

**Interfaces — Produces:**
- `pub fn filter_text(filters: &[TableFilter], types: &BTreeMap<String, Vec<String>>) -> Result<String, String>` = `format_editable(&to_doc_value(filter_document(..)))`; command `document_filter_text`; wrapper `documentFilterText(filters, filterTypes): Promise<string>`.
- `findCommandText(collection: string, filter: string): string`.
- Command `edit.copyQuery`, `Copy Query as mongosh`, `CmdOrCtrl+Alt+Y`.
- Grid prop `filterBar?: React.ReactNode` replaces the filter bar row (instead of `toolbarLeading`), and `filterErrorHint?: string`.

- [ ] **Step 1: Failing tests:** `filter_text_reads_back_as_the_same_filter`; `findCommandText('users', '{ "a": 1 }')` → `db.users.find({ "a": 1 })`; `findCommandText('odd keys', '')` → `db.getCollection("odd keys").find({})`; command cases.
- [ ] **Step 2:** `cargo test -p db-mongo filter_text` and `bun test src/lib/document/findCommand.test.ts` → FAIL.
- [ ] **Step 3:** Implement. Turning Advanced on with an empty draft fills it with `formatShell(await documentValueParse(await documentFilterText(…)))`; turning it off keeps the filter-bar conditions. The input takes the full row under the toolbar. On MongoDB the `OR is not supported` message ends with `Use Advanced for $or.`
- [ ] **Step 4:** `bun run test:all` → PASS (`ipcPermissions.test.ts` included).
- [ ] **Step 5:** Changelog; `git commit -m "feat(desktop): carry filter conditions into the MongoDB query"`.

### Task 9: Insert a document as JSON (U6)

**Files:** Modify `InsertRowDrawer.tsx`, `DocumentEditorDrawer.tsx`, `CollectionView.tsx`, `App.tsx`, command files. Test: `D/lib/document/documentInsert.test.ts`, command tests.

**Interfaces — Produces:** `jsonInsertTemplate(document: DocValue | null): string` (`'{\n  \n}'` for null; for a clone, `formatShell` without `_id`); `InsertRowDrawer` prop `onWriteAsJson?: () => void`; command `edit.insertDocumentJson`, `Insert Document as JSON…`, `CmdOrCtrl+Alt+J`, enabled on a writable collection. The drawer's save calls the existing `documentsInsert` (immediate, as SQL inserts are).

- [ ] **Step 1: Failing tests:** the two template cases; `enabled` is false for a view and a time series.
- [ ] **Step 2:** `bun test src/lib` → FAIL.
- [ ] **Step 3:** Implement. The drawer is already in the menu modal gate; keep it there. Title `Insert document`, button `Insert`.
- [ ] **Step 4:** `bun run test` → PASS; paste a document with `ObjectId()` and `ISODate()`, insert, find it.
- [ ] **Step 5:** Changelog; `git commit -m "feat(desktop): insert MongoDB documents as JSON"`.

### Task 10: Verify in the app

- [ ] **Step 1:** `bun run test:all` → PASS.
- [ ] **Step 2:** `bun run db:up && bun run dev`; repeat rows B1–B5 and U1–U7 of the spec on `shop.users`, `shop.orders`, `shop.odd_keys` and the `active_users` view.
- [ ] **Step 3:** Open a PostgreSQL table: JSON cell editor, filter bar, empty states and menus behave as before.
