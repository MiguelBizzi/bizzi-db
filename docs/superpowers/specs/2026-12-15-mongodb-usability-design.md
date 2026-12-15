# MongoDB usability: what a MongoDB user expects, inside Bizzi DB

Follow-up to `2026-11-18-mongodb-sql-parity-design.md`. That design stays: same grid, filter bar, Hide Columns, Pending Changes and drawers as SQL. This one fixes what broke and adds what MongoDB users expect, without a second copy of any screen.

## How it was tested

A debug build of this branch (bundle id `com.bizzidb.mongotest`, so the installed app's data was untouched), driven by hand against the `docker/mongo` seed on 2026-12-15.

## What works

- Filter bar: nested paths (`address.city = Lisbon`), array membership (`tags = vip`), date comparison (`createdAt > 2024-06-01`), combined with AND. Results matched `mongosh`.
- Advanced filter in shell syntax, including `ISODate()`.
- Inline cell edit stages in Pending Changes (not applied in this run).
- Query editor: highlighting, `aggregate` with `$group` and `$sort`, typed result tree.
- Structure view: index list and New Index drawer.

## Problems found

| # | Severity | What the user sees |
|---|---|---|
| B1 | Critical, data loss | Double-clicking a nested cell opens the app's internal wire format (`{"t":"object","entries":[…]}`). Saving ordinary JSON there stages the string `[object Object]`. Verified: `cellDocValue({city:'Porto'})` returns `{t:'string', v:'[object Object]'}`. |
| B2 | High | `_id = ObjectId('65a0…02')`, the form the grid itself displays, returns no rows and no message. |
| B3 | Medium | The JSON inspector textarea turns typed quotes into curly quotes, then reports invalid JSON. |
| B4 | Medium | Fields panel says "Click a field to add it to the filter" but copies the path (unless Advanced is on). |
| B5 | Low | Wording is SQL: "Save a PostgreSQL or MySQL connection", "Open a table", "Write SQL", "Add Row". |
| U1 | High | Nested values show only `{ 4 fields }` / `[ 2 items ]`. |
| U2 | High | No way to see `address.city` as a column. |
| U3 | Medium | Every string is quoted in the grid, which the SQL grid does not do. |
| U4 | Medium | JSON view shows Extended JSON (`{"$oid": …}`), not `ObjectId()` / `ISODate()`. |
| U5 | Medium | Advanced filter is a ~200px box that wraps the toolbar to two rows; it starts empty even with filter-bar conditions applied. |
| U6 | Medium | Inserting means filling one form row per field; a JSON document cannot be pasted. |
| U7 | Low | No "Copy Document". |

Not a product bug: the debug build aborted twice inside `tao`'s `send_event` under synthetic background clicks. Rebuilt without debug assertions, it did not recur.

## What MongoDB users expect

From the Compass and Studio 3T documentation:

- Compass: list, JSON and table views; drilling into nested objects and arrays; dot-notation and `$elemMatch` filters; `new Date()` / `NumberLong()` in the filter bar; "Add to query" from a field; in-place editing; Copy document; insert through a JSON editor.
- Studio 3T: "Show Embedded Fields" expands nested fields into columns; stepping into arrays; copy field path and document; a visual query builder whose shell code is visible and reusable.

Sources: [Compass: view documents](https://www.mongodb.com/docs/compass/documents/view/), [Compass: query](https://www.mongodb.com/docs/compass/query/filter/), [Compass: modify](https://www.mongodb.com/docs/compass/documents/modify/), [Studio 3T: table view](https://studio3t.com/knowledge-base/3t-build/3t-desktop-ide/table-view/), [Studio 3T: visual query builder](https://studio3t.com/knowledge-base/3t-build/3t-desktop-ide/visual-query-builder/). No broad user survey was found; this is what the leading tools offer, not measured demand.

## Design

1. **Values read and write as shell syntax** (`ObjectId("…")`, `ISODate("…")`, `NumberLong("…")`, `NumberDecimal("…")`) in the nested-value editor, the JSON view and filters. The existing Rust shell parser reads it back. BSON types survive the round trip.
2. **The filter bar stays the main tool.** It learns typed literals, takes fields from the Fields panel, and can hand its conditions to Advanced as a MongoDB query that can be copied.
3. **Nested data is visible in the grid**: an inline preview, and Expand Field to turn `address` into `address.city`, `address.zip`… columns that sort, hide, filter and edit like any column.
4. **Writing documents**: the Insert Row form stays; "Write as JSON" opens a document editor.
5. **Words follow the paradigm**: documents and collections on MongoDB.

Constraints from the earlier design and `CLAUDE.md` apply: one grid and filter bar with narrow seams, no engine-name branching in shared UI, SQL behaviour unchanged and tested, every new action has a command, menu item and shortcut.

## Not in this pass

Explain plan; a table view for query-tab results; aggregation builder; `OR` / `$elemMatch` in the filter bar (Advanced covers them); stepping into arrays; a connection name derived from a URI typed by hand (`r`).

## Calls the product owner should check

- Plain string columns drop the quotes; `mixed` columns keep them, so `31` and `"31"` stay distinct.
- Expanded columns are editable.
- Expansion is remembered only while the tab is open.
- New shortcuts: ⌘⌥X expand/collapse field, ⌘⌥C copy document, ⌘⌥Y copy query, ⌘⌥J insert as JSON.
