# Changelog

All notable changes to Bizzi DB are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project follows [Semantic Versioning](https://semver.org/).

New entries go under `## [Unreleased]`; the release process moves them under a version heading. Write for people who use the app, not for people who read commits. See [RELEASING.md](RELEASING.md).

## [0.1.32] - 2026-12-22 - Supabase

Bizzi DB now has Supabase as its own database type, with your tables, row level security and project services in view.

### New

- Connect to Supabase by pasting a session pooler or direct connection string from your project dashboard. The shared pooler's transaction mode (an address ending in pooler.supabase.com, on port 6543) is not supported: if you paste it, the app switches you to the session pooler and tells you why. The dedicated pooler, on port 6543 of your project's own address, is still accepted. A connection already saved as PostgreSQL stays that way until you change its database type.
- The sidebar shows your own schemas by default, and Supabase's are labeled. The structure of platform tables is locked, and tables such as stored file records are read-only, with the reason shown.
- Row level security: public tables with it off are marked, and each table lists its policies. Turning it on or off and dropping a policy wait in Pending Changes. Start a new policy from a template with Cmd+Alt+R (Ctrl+Alt+R on Windows and Linux). New tables start with it on.
- Project Overview (Cmd+Alt+P, or Ctrl+Alt+P) shows whether your project is healthy, safe and close to a limit: database size, connections, slow statements, missing and unused indexes, and security findings ranked by severity. It also covers users and the newest sign-ups, storage per bucket, Realtime tables, API time limits, scheduled jobs, extensions and the names of your Vault secrets. It never reads passwords or secret values. You can add or remove Realtime tables and turn on row level security from there, and those changes wait in Pending Changes too. When you come back to the page it shows what it last read right away and refreshes it.
- Change your project from the overview. Confirm a user's email, ban a user for a while or until you lift it, sign a user out everywhere, or delete a user. Create a storage bucket (Cmd+Alt+B, or Ctrl+Alt+B) and change who can read it, its size limit and its file types. Turn extensions on and off, pause and resume scheduled jobs, set how long API statements may run, and fix most security findings. A change that can break something says so before you add it. Each one waits in Pending Changes with its SQL, and one that finds nothing to change fails instead of looking applied.
- Find any user by email, phone or ID, not only the newest ones, and manage them the same way. The search shows up to 20 users. In a very large project, part of an email can take too long to look for; the app then says so, and the whole email, phone or ID is still found right away.
- Take away the API's right to run a function that skips row level security, and update an extension when a newer version is available.
- From the performance findings you can create the index a foreign key is missing, drop an unused index, open a slow statement in a query tab, and stop a query that has been running too long. Stopping a query happens right after you confirm it.
- SSL mode Enabled checks that you are talking to your Supabase server, using Supabase's root certificate, which comes with the app. It does not work together with an SSH tunnel. New connections to a remote server still start on Require, which encrypts without checking.
- What Bizzi DB cannot do is one click away. Each part of the overview has an Open in Supabase menu that goes to its own pages in your project's dashboard, and so do each user and each bucket. A list at the end covers what lives only there: Edge Functions, API keys, backups and the size of your server. Open Supabase Dashboard is also in the View menu (Cmd+Alt+O, or Ctrl+Alt+O). The links open in your browser, where you need to be signed in, and they are hidden for a local or self-hosted Supabase.
- Row and context menus work from the keyboard, also after you open one with the mouse: the arrow keys move, Enter chooses and Escape goes back to where you were.
- File uploads stay in the Supabase dashboard.
- A Supabase connection can open up to three connections more than its pool size, for schema checks, the overview and the user search. The connection form shows the total under Pool Size, so you can stay within your project's limit.
- Once you save a Supabase connection, do not go back to version 0.1.31 or earlier on the same computer. Those versions cannot load your saved connections, and opening one clears your open tabs, including query text you had not saved. The connections come back when you return to this version or a newer one.

### Better

- PostgreSQL and Supabase databases open much faster when the server is far away, and so does refreshing the schema. The app now asks for everything it needs at once instead of one question at a time.

### Fixed

- A connection started from Connect New Database… in the connection switcher can now be tested and saved.
- When two schemas have a table with the same name, a table tab no longer opens, refreshes or edits the one from the other schema. If its own table is gone, the tab says so.
- Following a foreign key no longer lands on a table with the same name in another schema.
- Row edits, row deletes and Empty or Drop table actions waiting in Pending Changes now stay with the connection you made them on. Before, switching to another database with a table of the same name could apply them there. They are back when you reopen the first connection, and deleting a connection discards them.
- When a PostgreSQL or Supabase connection fails, you now see why, such as a wrong password, a database that does not exist or a server that cannot be reached, instead of "db error".
- Editing a connection to point at another server or database no longer carries its pending changes over. They are discarded when you connect to the new one, with a message saying how many, and open tables reload from it. Unsaved edits to an existing view, function or procedure are dropped too, so that they cannot overwrite the one on the new server.
- If a connection is closed, reconnected or pointed at another database while changes are being applied, the ones not yet sent now stay unsent. Before, the rest could run on the new database. A message says how many were applied, to which database, and how many were not sent, also when one of them fails or the new connection is not ready yet.
- After you apply an edit while the connection is reconnecting to the same database, the table shows the new values once it is back.
- The connection list in the title bar closes when you choose a connection.
- Saving an edit that points an open connection at another database now tells you that what is open stays on the previous one until you choose Reconnect.
- When you reconnect twice in a row, a slow first attempt can no longer close or replace the newer connection.
- Messages no longer cover the Approve all button while Pending Changes is open.
- A table that fails to load now says why, with a Retry button, instead of staying on its loading placeholder.
- Changes you make while others are being applied are no longer lost. They stay in Pending Changes, ready to approve.
- If applying changes fails after you have switched to another connection, the error now names the connection it came from and no longer shows up in the other one's Pending Changes.
- Your saved tabs and unsaved query text are no longer erased when something fails to load as the app starts, for example a connection type this version does not know. Everything that can be read still opens, and the connection list shows the error with a Retry button. If the tabs themselves cannot be read, they are left untouched and the app tells you that new tabs are not being saved until a retry works.
- On macOS and Linux, a MySQL connection to a remote server or through an SSH tunnel now always stays on the server you entered. Before, it could silently switch to a MySQL server running on your own computer if that one accepted the same user, password and database.
- Database Metrics now shows only figures read from your database: active connections, total size, table count and storage by table. The queries per second and latency chart, cache hit ratio, connection limit, pool usage and "Healthy" status were placeholders, not measurements, and are gone. If you relied on them, check those values on your server.

## [0.1.31] - 2026-12-21 - Portuguese and Spanish

Use Bizzi DB and its website in Portuguese or Spanish.

### New

- Bizzi DB and its website are now available in Portuguese and Spanish. Pick a language in Settings; it follows your system language until you do.

## [0.1.30] - 2026-12-15 - MongoDB connections

Bizzi DB now connects to MongoDB as well as PostgreSQL, MySQL and SQL Server.

### New

- Connect to MongoDB with a `mongodb://` or `mongodb+srv://` connection string or the form, including Atlas and SSH tunnels.
- Browse collections in the grid or as JSON, filter and sort them, and expand nested objects into columns.
- Edit, insert, clone and delete documents. Edits and deletes wait in Pending Changes until you approve them.
- Run shell commands in a query tab, with autocomplete and highlighting.
- Create and drop collections, and manage indexes and validation rules.
- Export a collection as JSON, NDJSON or CSV.
- Kerberos, LDAP, X.509, AWS IAM and OIDC sign-in are not supported yet.

### Better

- Find in the SQL editor is now a floating panel with a match counter, search options and a replace row.

### Fixed

- The close button in the What's New sheet now works.
- After you change a table's columns, an open table no longer keeps hidden columns, sorts, filters or selections for columns that are gone.
- The empty connection list no longer mentions only PostgreSQL and MySQL, and the JSON value editor no longer autocorrects what you type.

## [0.1.29] - 2026-11-14 - Foreign key sheet and What's New

Choose foreign key values from a searchable sheet, and read what changed after each update.

### New

- Choosing a foreign key value opens a searchable sheet of the referenced table instead of a small dropdown. Type words to match names, emails or IDs, add filters such as `status = 'active'`, pick a row with the arrow keys and Enter, or set the value to NULL when the column allows it. Open it by double-clicking a foreign key cell, from the cell's right-click menu, or with ⌘J (Ctrl+J) on the selected cell or a foreign key field in Insert Row.
- Clicking a grid cell selects it; press Enter to edit it.
- After an update, a What's New sheet lists what changed since the version you had, including every release you skipped. It shows once per update. To read every release's notes at any time, click the sparkle button next to Settings or choose Help → What's New.

### Fixed

- An app that is several versions behind now updates straight to the newest release. If a newer version ships while an earlier update is downloaded and waiting, Restart to update installs the newest one instead of stepping through each.
- Saving a view or routine you did not change no longer adds a pending change on MySQL and SQL Server.
- Tabs for views and procedures use the same icons as the sidebar.
- The window reopens on the same screen, at the same position and size, after you quit or the app restarts to update.

## [0.1.28] - 2026-11-02 - SQL Server

Bizzi DB now connects to SQL Server as well as PostgreSQL and MySQL.

### New

- Connect to SQL Server 2017 or newer, one database at a time, with a SQL login and the same TLS choices as the other engines. Browse schemas, tables, views, routines and indexes, run SQL, edit rows, and apply pending changes in one transaction.
- Paste a `sqlserver://` or `mssql://` address to fill the connection form. Identity, computed, and rowversion columns stay read-only in the grid, and a SQL export splits inserts into batches of 1000 rows.

### Fixed

- Applying several pending changes on SQL Server keeps each procedure or view in its own batch. An index change that only updates included columns or options is saved, and renaming an index while changing its keys drops the current name.
- A query SQL Server cannot page on the server returns one page instead of every row. A failed script no longer leaves the next statement unable to insert an identity value. Foreign key search treats `%` and `_` as ordinary characters, and a foreign key keeps its ON UPDATE action.
- A host written as `HOST\INSTANCE` is rejected with an explanation. SQL Server named instances are not supported.

## [0.1.27] - 2026-10-31 - MySQL

Bizzi DB now connects to MySQL as well as PostgreSQL.

### New
- Connect to MySQL 8. Browse databases, tables, views, routines and indexes, run SQL, and change the schema the same way you do for PostgreSQL.
- Leave the database blank to list every user database, or paste a `mysql://` or `jdbc:mysql://` address to fill the connection form.
- Generated columns stay read-only. Saving a column, foreign key, view or routine keeps comments, fractional seconds, ON UPDATE, check options, and the original routine if the new definition does not apply.

## [0.1.26] - 2026-10-27 - ENUM lists and foreign key shortcuts

Editing an ENUM cell now offers only the allowed values, and the foreign key popup can copy or jump to the referenced row.

### New
- Double-clicking an ENUM cell in a table now opens a list of the allowed values, instead of a free-text field. Press Esc to cancel.
- The foreign key popup has a **Copy row** button that copies the referenced row as JSON.
- **View table** in the foreign key popup is now **Go to row**. It opens the table filtered to that row, or reuses the table's tab if it is already open.
- The sidebar can be collapsed and resized.
- Error messages have a copy button, and their text can be selected.

## [0.1.25] - 2026-10-26 - SQL colours are back

SQL in the editor is colour-coded again, and the app shows up as Bizzi DB in your system's process list.

### Fixed
- In 0.1.24, SQL in the editor showed in a single colour. Keywords, strings, numbers and comments are coloured again. Autocomplete was not affected.
- Activity Monitor, the Dock and Force Quit on macOS now list the app as Bizzi DB instead of db-desktop. On Linux the program is now called bizzi-db.

## [0.1.24] - 2026-10-26 - Black screen fix

Opening a query tab or connecting to a database no longer turns the window black.

### Fixed
- Since 0.1.20, opening a new query tab, or connecting to a database (which opens an Untitled query), could turn the whole window black with no message. The SQL editor loads correctly again on macOS, Windows and Linux.
- If part of the app fails to display, you now see the error with Try again or Reload and a button to copy the details, instead of a blank window. The rest of the app keeps working.
- Errors and crashes are recorded in `crash.log` in the app's log folder (`~/Library/Logs/com.bizzidb.app` on macOS), so a report can include what went wrong.

## [0.1.23] - 2026-10-24 - Linux packages

The Linux `.deb` and AppImage announced in 0.1.21 are now published with each release. 0.1.22 did not include them.

### New
- Download the Linux x86_64 `.deb` (Debian, Ubuntu) or AppImage (other distributions) from the release page. Both update themselves from inside the app.

## [0.1.22] - 2026-10-24 - Release pipeline fix

The app itself is unchanged since 0.1.21.

### Fixed
- The Linux packages were meant to ship with this release but a release pipeline error kept them off. They follow in 0.1.23.

## [0.1.21] - 2026-10-23 - Bizzi DB for Linux

Bizzi DB now runs on Linux, exports save through your system's save dialog, and table filters are easier to write.

### New
- Linux x86_64 packages are published with each release: a `.deb` for Debian and Ubuntu, and an AppImage for other distributions. They update themselves from inside the app like the macOS and Windows versions.
- On Linux, shortcuts use Ctrl and Alt like on Windows, with Ctrl+Shift+R to refresh the schema, Ctrl+Shift+W to close the window and Ctrl+Q to quit. Combinations your desktop reserves are left to it.
- Passwords on Linux are kept in the Secret Service keyring (GNOME Keyring or KWallet) when the system keychain is turned on in Settings. Bizzi DB checks that one is running before it lets you enable it.
- Table filters no longer need quotes: `name = john smith`, `email = a@b.com` and `name = 'john smith'` all work, and so do column names with spaces. AND and OR only split a filter when another condition follows.
- The filter panel opens ready to type, and applied filters show as chips that expand into column, operator and value controls. Add condition adds a blank row.

### Fixed
- Exporting table data and saving the ERD as an image now open the system save dialog. Before, nothing was saved and no error was shown. A toast shows the saved path with a Show in folder action.
- Opening the filter column dropdown puts the cursor in its search box.
- Saving settings no longer blocks the window.

## [0.1.20] - 2026-10-22 - Bizzi DB for Windows

Bizzi DB now runs on Windows, with the same look as on macOS and the keyboard shortcuts Windows users expect.

### New
- A Windows x64 installer is published with each release. It installs for your user only and updates itself from inside the app like the macOS version. It is not code-signed yet, so the first install shows a SmartScreen warning: choose More info, then Run anyway.
- On Windows, shortcuts use Ctrl and Alt, Delete removes selected rows, F5 refreshes the table, Ctrl+Tab moves between tabs and F11 toggles full screen. Tap Alt to open the menu.
- Passwords on Windows are kept in Windows Credential Manager when the system keychain is turned on in Settings.

## [0.1.19] - 2026-10-20 - A collapsible sidebar, and errors you can copy

The sidebar folds down to a slim rail or resizes to fit, error messages can be copied, and Bizzi DB is now set up for outside contributors.

### New
- Collapse the sidebar to an icon rail, or drag its edge to resize it. Both stay as you left them. Use View → Toggle Sidebar (Cmd+B) or the command palette.
- Error messages have a copy button, and their text can be selected. This covers failed queries, pending changes, and the schema, view and function designers.

### Better
- There is now a contributing guide, a code of conduct and a governance note, with issue forms and a pull request template, so reporting a bug or sending a fix is easier.
- Security problems can be reported privately from the repository's Security tab.
- Release notes on GitHub are now taken from the changelog, and every change is built and checked automatically before it is merged.

## [0.1.18] - 2026-10-18 - A native menu bar, and objects managed in place

Actions now live in a native menu with keyboard shortcuts, and you can design views, write functions and inspect indexes without leaving the app.

### New
- A native macOS menu bar holds the main actions, with keyboard shortcuts for them. Help → Keyboard Shortcuts lists them all.
- Create views from File → New View, with a designer and the SQL it will run.
- Functions and procedures are listed in the schema view. Create, edit and drop them, with a code editor for the body.
- Indexes open in a drawer with their definition, and can be dropped after you confirm.

### Fixed
- Menu commands no longer fire while a dialog or drawer is open.
- A failed statement in a script no longer leaves the connection stuck in an aborted transaction.

## [0.1.17] - 2026-10-15 - Errors that tell you what went wrong

When a query fails you now see what the database actually said, what kind of problem it is, and where it happened. You can also run just part of your script.

### New
- Failed queries show the database's own message with its error code and a category: syntax, missing table or column, constraint, permission, connection or timeout.
- The error card points at the line and column, shows the offending line with a caret under it, and includes the database's hint, detail and the table, column or constraint involved.
- Cmd+Enter runs the selected SQL, or the statement under the cursor when nothing is selected. Cmd+Shift+Enter, or the run button menu, runs the whole script.

### Better
- The editor and the database agree on where each statement starts and ends, so what you see highlighted is what runs.

## [0.1.16] - 2026-10-14 - Filters that search the whole table

Table filters now ask the database instead of only looking at the rows already on screen.

### Fixed
- Filtering by `id = 4477` finds the row even when it is not on the page you are viewing.
- Equality filters now behave like a real query: case-sensitive, exactly as Postgres compares them.

### Better
- Filtering counts the matching rows for paging, and changing a filter takes you back to page 1.
- Export respects the filters you have on, and load errors show up as a toast.

## [0.1.15] - 2026-10-14 - Big tables, no more waiting

Tables and query results load one page at a time, and scrolling stays smooth with thousands of rows.

### New
- Paging for table rows and query results, with the total counted on demand.
- Copy and export now grab every row, not just the page you have loaded, with a progress toast.

### Better
- Grids only draw what is on screen. Wide, tall results scroll smoothly and no longer risk running out of memory.
- Each connection keeps its own open tabs, so switching databases no longer wipes your workspace.
- Reopening a table tab reuses the rows you already fetched.

## [0.1.14] - 2026-10-14 - A friendlier SQL editor

Better autocomplete and colours in the editor, tables you can create without writing DDL, and a storage view.

### New
- Create tables straight from the schema view.
- Storage distribution chart in database metrics, to see which tables take the space.

### Better
- The SQL editor follows your theme in light and dark, and completions understand the query you are writing, quoted names included.
- Each SQL tab remembers its own state, and results refresh when the table they read from changes.
- Opening a connection shows a spinner, names the target, and reports a failure as a toast.

### Fixed
- Boolean columns come back as true and false instead of the text "t" and "f".

## [0.1.13] - 2026-10-13 - Motion, with a calm switch
<!-- from: 0.1.12, releases: 2 -->

Modals, drawers, menus and tabs now move in and out, and you can turn it all down.

### New
- Animated modals, drawers, menus and popovers, plus press, focus and validation feedback.
- A motion preference with a reduced-motion mode.

### Fixed
- Reopening a panel mid-animation no longer reuses the old one, and closing panels stop taking clicks and keystrokes.
- Each DMG release uses its own volume name, so an older installer cannot get in the way.

## [0.1.11] - 2026-10-13 - A proper install and updates that work
<!-- from: 0.1.6, releases: 6 -->

A new identity, an installer that looks right on every Mac, and in-app updates you can trust.

### New
- New Bizzi DB mark across the app, tray, installer and website.
- A branded DMG installer with a drag-to-Applications background.

### Better
- Updates download in the background and are checked against a signature before they install.

### Fixed
- The update banner now reaches "ready" instead of stalling after the download.
- Searching tables matches table names only, so results stop filling with unrelated hits.
- The installer background loads on every Mac.

## [0.1.5] - 2026-10-09 - The first public builds
<!-- from: 0.1.0, releases: 6 -->

The foundation: connections, a SQL editor, an editable grid, schema tools and an ERD for Postgres on macOS.

### New
- Postgres connections with SSH tunnels and SSL, with passwords kept in the OS keychain.
- SQL editor, table grid with pending changes you review before they run, and a schema designer.
- Interactive ERD, command palette, and in-app update checks from GitHub Releases.
