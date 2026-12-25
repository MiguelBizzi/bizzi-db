# Changelog

All notable changes to Bizzi DB are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project follows [Semantic Versioning](https://semver.org/).

New entries go under `## [Unreleased]`; the release process moves them under a version heading. Write for people who use the app, not for people who read commits. Keep entries short and high level: see the [changelog rules](.claude/rules/changelog.md) and [RELEASING.md](RELEASING.md).

## [Unreleased] - File import and JSON tree editor

Import files, work with JSON as a tree, and edit rows more safely.

### New
- Import CSV, JSON and NDJSON files into a table or collection (⌘O / Ctrl+O), or drop them on it.
- Browse, search and edit JSON as a tree, on every database (⌘⇧J / Ctrl+Shift+J).
- Production connections warn before DROP, TRUNCATE, and UPDATE or DELETE without WHERE.

### Fixed
- Edits with a multi-column key no longer change other rows, and rows without a key are read-only.
- Turning on the system keychain now removes saved passwords from the local file.
- Query columns sharing a name, SQL Server backslashes and MongoDB's Pending Changes button now work.

## [0.1.33] - 2026-12-24 - Themes

Make Bizzi DB look the way you like.

### New
- Themes with light and dark mode, plus your own custom themes.
- Choose the app's fonts and text size (⌘+ / ⌘-).

### Better
- Settings is now a full page.
- Tab accepts the SQL suggestion, with a preview of it as you type.
- Every SQL statement says what it did, with the right row count on MySQL too.

### Fixed
- Query results stay editable with subqueries in WHERE and with `name` or [name] quoting.

## [0.1.32] - 2026-12-22 - Supabase

Bizzi DB now supports Supabase as its own database type.

### New
- Connect to Supabase, browse your tables and manage row level security policies.
- Project Overview for health, security, performance, users and storage.
- Before going back to 0.1.31 or earlier, know that saved Supabase connections clear your open tabs.

### Better
- Remote PostgreSQL and Supabase databases open much faster.

### Fixed
- Pending changes can no longer apply to the wrong database.
- Saved tabs and queries are no longer lost when something fails to load.

## [0.1.31] - 2026-12-21 - Portuguese and Spanish

Use Bizzi DB and its website in Portuguese or Spanish.

### New
- Choose your language in Settings. It follows your system language by default.

## [0.1.30] - 2026-12-15 - MongoDB

Bizzi DB now connects to MongoDB.

### New
- Connect to MongoDB, including Atlas and SSH tunnels.
- Browse, edit and export documents, and run shell commands.
- Manage collections, indexes and validation rules.

### Better
- New find and replace panel in the SQL editor.

### Fixed
- Open tables stay in sync after you change their columns.

## [0.1.29] - 2026-11-14 - Foreign key sheet and What's New

Pick foreign key values from a searchable sheet, and see what changed after each update.

### New
- Search and filter the referenced table when choosing a foreign key value (⌘J / Ctrl+J).
- What's New shows the changes after each update.

### Better
- Clicking a cell selects it, and Enter edits it.

### Fixed
- Updates jump straight to the newest version.
- The window reopens where you left it.

## [0.1.28] - 2026-11-02 - SQL Server

Bizzi DB now connects to SQL Server.

### New
- Connect to SQL Server 2017 or newer: browse, query, edit rows and change the schema.
- Paste a `sqlserver://` address to fill the connection form.

## [0.1.27] - 2026-10-31 - MySQL

Bizzi DB now connects to MySQL.

### New
- Connect to MySQL 8: browse, query, edit rows and change the schema.
- Paste a `mysql://` address to fill the connection form.

## [0.1.26] - 2026-10-27 - ENUM lists and foreign keys

Faster editing of ENUM values and foreign keys.

### New
- ENUM cells offer a list of the allowed values.
- Copy a referenced row, or jump to it, from the foreign key popup.

### Better
- The sidebar can be collapsed and resized.
- Error messages can be copied.

## [0.1.25] - 2026-10-26 - SQL colors are back

SQL in the editor is color-coded again.

### Fixed
- Restored syntax colors in the SQL editor.
- The app now appears as Bizzi DB in your system's process list.

## [0.1.24] - 2026-10-26 - Black screen fix

Opening a query tab no longer turns the window black.

### Fixed
- Fixed a black screen when opening a query tab or connecting to a database.
- Errors now show a message with a retry button instead of a blank window.

## [0.1.23] - 2026-10-24 - Linux packages

The Linux downloads are now available.

### New
- Download Bizzi DB as a `.deb` or AppImage.

## [0.1.22] - 2026-10-24 - Maintenance release

No changes to the app.

### Fixed
- Release process fixes. The Linux downloads arrive in 0.1.23.

## [0.1.21] - 2026-10-23 - Bizzi DB for Linux

Bizzi DB now runs on Linux.

### New
- Linux support, with in-app updates.

### Better
- Table filters no longer need quotes.

### Fixed
- Exporting data and saving the ERD image now work.

## [0.1.20] - 2026-10-22 - Bizzi DB for Windows

Bizzi DB now runs on Windows.

### New
- Windows installer, with in-app updates and familiar keyboard shortcuts.
- The installer is unsigned: if SmartScreen warns you, choose More info, then Run anyway.

## [0.1.19] - 2026-10-20 - Collapsible sidebar

More room to work, and errors you can copy.

### New
- Collapse or resize the sidebar.
- Copy error messages with one click.

## [0.1.18] - 2026-10-18 - Native menu bar

A native menu, plus tools for views, functions and indexes.

### New
- macOS menu bar with keyboard shortcuts.
- Design views and write functions and procedures in the app.
- Inspect and drop indexes.

### Fixed
- A failed script no longer leaves the connection stuck.

## [0.1.17] - 2026-10-15 - Clearer errors

See exactly what went wrong, and run part of a script.

### New
- Query errors show the database's message and point to the line that failed.
- Run just the selection or the current statement with ⌘Enter (Ctrl+Enter).

## [0.1.16] - 2026-10-14 - Filters search the whole table

Table filters now search every row, not only the ones on screen.

### Better
- Paging and export follow your filters.

### Fixed
- Filters find rows on any page.

## [0.1.15] - 2026-10-14 - Faster big tables

Large tables and results load a page at a time.

### New
- Paging for tables and query results.

### Better
- Smooth scrolling through large results.
- Each connection keeps its own tabs.

## [0.1.14] - 2026-10-14 - A friendlier SQL editor

Better autocomplete, visual table creation and a storage view.

### New
- Create tables without writing SQL.
- See which tables take the most space.

### Better
- Smarter autocomplete and theme-aware colors.

### Fixed
- Boolean values display as true and false.

## [0.1.13] - 2026-10-13 - Smoother motion
<!-- from: 0.1.12, releases: 2 -->

Smoother animations, with a setting to reduce them.

### New
- Animated menus, dialogs and tabs.
- Reduced motion setting.

### Fixed
- Closing panels no longer capture clicks or keystrokes.

## [0.1.11] - 2026-10-13 - Installer and updates
<!-- from: 0.1.6, releases: 6 -->

A new logo, a proper macOS installer and reliable updates.

### New
- New logo and macOS installer.

### Better
- Updates download in the background and are verified before installing.

### Fixed
- Table search matches table names only.

## [0.1.5] - 2026-10-09 - The first public builds
<!-- from: 0.1.0, releases: 6 -->

A PostgreSQL client for macOS.

### New
- Connect to Postgres, with SSH tunnels and SSL.
- SQL editor and editable table grid, with changes reviewed before they run.
- Schema designer, ERD and command palette.
