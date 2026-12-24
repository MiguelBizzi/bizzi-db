<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/svg/lockup-horizontal-on-dark.svg">
    <img alt="Bizzi DB" src="assets/brand/svg/lockup-horizontal-on-light.svg" height="72">
  </picture>
</p>

<h1 align="center">Bizzi DB</h1>

<p align="center"><strong>PostgreSQL, MySQL, SQL Server, MongoDB, and Supabase, native and fast.</strong><br>A private desktop workspace for browsing data, designing schemas, and running SQL.</p>

<p align="center">
  <a href="https://github.com/MiguelBizzi/bizzi-db/releases/latest"><strong>Download</strong></a> ·
  <a href="https://bizzidb.vercel.app/">Website</a> ·
  <a href="#start-querying">Getting started</a> ·
  <a href="#features">Features</a> ·
  <a href="SECURITY.md">Security</a> ·
  <a href="#contributing">Contribute</a> ·
  <a href="https://buymeacoffee.com/miguelbizzi">Buy me a coffee</a>
</p>

<p align="center">
  <a href="Cargo.toml"><img src="https://img.shields.io/badge/Built_with-Tauri_%C2%B7_React_%C2%B7_Rust-d87943" alt="Built with Tauri, React, and Rust"></a>
  <a href="https://github.com/MiguelBizzi/bizzi-db/releases/latest"><img src="https://img.shields.io/badge/Platform-macOS%20%7C%20Windows%20%7C%20Linux-15171c" alt="Available for macOS, Windows, and Linux"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-d87943" alt="MIT license"></a>
  <a href="https://github.com/MiguelBizzi/bizzi-db/actions/workflows/test.yml"><img src="https://github.com/MiguelBizzi/bizzi-db/actions/workflows/test.yml/badge.svg?branch=main" alt="Test status"></a>
</p>

Bizzi DB is a PostgreSQL, MySQL, SQL Server, MongoDB, and Supabase client written with [Tauri](https://tauri.app), React, and Rust. It runs natively on macOS, Windows, and Linux, keeps your connections and passwords local, and starts quickly without a browser engine behind it. There is no account to create and no cloud service in between.

<!-- Add a screenshot at assets/brand/png/app-screenshot.png and uncomment:
![Bizzi DB showing a table grid, schema diagram, and SQL editor](assets/brand/png/app-screenshot.png)
-->

## Features

| Feature | What you can do |
|---|---|
| **Data grid** | Open any table in a spreadsheet-style grid. Filter with expressions, choose visible columns, follow foreign keys, and insert rows from a side drawer. Export to CSV. |
| **Reviewed changes** | Edits are staged in a pending changes drawer. Review each one, discard what you don't want, then apply the rest. |
| **Schema diagram** | Explore tables and relationships in an interactive entity-relationship diagram. |
| **Schema designer** | Add, edit, and delete columns from a visual table designer. |
| **SQL editor** | Work in multiple tabs with query history and saved statements. Inspect query plans with EXPLAIN output. |
| **Supabase** | The sidebar shows your own schemas by default and labels the platform's. The Project Overview shows health, security, and performance, and lets you manage row level security, users, buckets, Realtime, scheduled jobs, API time limits, and extensions. Edge Functions, API keys, and file uploads stay in the Supabase dashboard, one click away. |
| **Metrics and activity** | See open connections, total size, and which tables take the space, plus a log of what you have run. |
| **Command palette** | Run actions from the keyboard. |
| **Themes** | Pick a theme in light or dark mode, or follow your system. Make your own from six colors, and choose the fonts and text size. |
| **Languages** | English, Portuguese, and Spanish, in the app and on the website. Pick one in Settings; until you do, it follows your system language. |
| **Native on every platform** | Each platform gets its own menus, window controls, and shortcuts. Ctrl replaces Cmd on Windows and Linux. Export and diagram saves use your system's save dialog. |
| **Keychain storage** | Turn on the system keychain in Settings to keep passwords in macOS Keychain, Windows Credential Manager, or the Linux Secret Service keyring. Otherwise they stay in a local secrets file that only your user account can read. |
| **SSL by default** | SSL is on for remote hosts. Bizzi DB warns you before you turn it off for a remote server. |
| **Auto updates** | Checks on launch and every six hours. Updates download in the background, are verified, and install only after you confirm. |

## Install

| Platform | Installation |
|---|---|
| **macOS** | [Download the universal DMG](https://github.com/MiguelBizzi/bizzi-db/releases/latest) for Apple silicon or Intel. Drag Bizzi DB into Applications and open it. |
| **Windows** | [Download the x64 installer](https://github.com/MiguelBizzi/bizzi-db/releases/latest) (`Bizzi DB_<version>_x64-setup.exe`) and run it. It installs for your user only, so no administrator rights are needed. The installer is not code-signed yet: the first time, SmartScreen shows "Windows protected your PC". Choose **More info → Run anyway**. |
| **Linux** | [Download the `.deb` or the AppImage](https://github.com/MiguelBizzi/bizzi-db/releases/latest) for x86_64. On Debian or Ubuntu, run `sudo apt install ./Bizzi.DB_<version>_amd64.deb`. Otherwise make the AppImage executable (`chmod +x`) and run it. |
| **From source** | See [Development](#development). |

The first install is always manual. After that, Bizzi DB updates itself from the same GitHub Release.

## Start querying

1. Open Bizzi DB and add a connection. Pick PostgreSQL, MySQL, SQL Server, MongoDB, or Supabase (or paste a connection string), then the host, port, database, and user. For Supabase, copy the session pooler or direct string from **Connect** in your dashboard; the shared pooler's transaction mode (`*.pooler.supabase.com` on port 6543) is not supported, while the dedicated pooler on `db.<ref>.supabase.co:6543` is accepted. The database can be left blank for MySQL; it only sets the default schema. Turn on SSL for remote servers.
2. Pick a table in the sidebar to browse its data, or open the SQL editor to write a query.
3. Review pending changes before you apply them.

To try Bizzi DB without a server of your own, run the local test database described in [Development](#development).

## Security

Bizzi DB is local-only. There is no application backend. Read [SECURITY.md](SECURITY.md) for the data flow, accepted risks, and the update trust model.

To report a vulnerability or a credential or data-exposure bug, use [Report a vulnerability](https://github.com/MiguelBizzi/bizzi-db/security/advisories/new) instead of opening a public issue.

## Contributing

Found a bug or have an idea? [Open an issue](https://github.com/MiguelBizzi/bizzi-db/issues). Pull requests are welcome against `main`. Read [CONTRIBUTING.md](CONTRIBUTING.md) first; it covers setup, tests and the sign-off every commit needs. Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md), and [GOVERNANCE.md](GOVERNANCE.md) explains how decisions are made.

### Development

You need [Bun](https://bun.sh) 1.3 or later, [Rust](https://rustup.rs) 1.88 or later, and [Docker](https://www.docker.com) for the local test database. On Windows you also need the Visual Studio Build Tools (C++ workload), [Strawberry Perl](https://strawberryperl.com) and [NASM](https://www.nasm.us), which the bundled OpenSSL build uses. On Linux, install the WebKitGTK development packages first. This is the Debian and Ubuntu list; other distributions need their equivalents:

```sh
sudo apt-get install -y libwebkit2gtk-4.1-dev libsoup-3.0-dev libjavascriptcoregtk-4.1-dev librsvg2-dev libayatana-appindicator3-dev libsecret-1-dev libssl-dev
```

Then, on any platform:

```sh
bun install
bun run db:up   # Postgres on 127.0.0.1:5433 (postgres/postgres), MySQL 8.4 on 127.0.0.1:3307 (root/mysql), SQL Server on 127.0.0.1:1434 (sa/Mssql_dev_1), MongoDB on 127.0.0.1:27018 (root/mongo), and a Supabase-shaped Postgres on 127.0.0.1:5434 (postgres/postgres)
bun run dev     # launch the desktop app
```

Run the tests with `bun run test`. To cut a release, follow [RELEASING.md](RELEASING.md).

## Support the project

Bizzi DB is free and open source. If it saves you time, you can support its development on [Buy Me a Coffee](https://buymeacoffee.com/miguelbizzi).

[![Buy Me a Coffee](https://img.shields.io/badge/Buy_me_a_coffee-miguelbizzi-d87943?logo=buymeacoffee&logoColor=white)](https://buymeacoffee.com/miguelbizzi)

## Acknowledgements

Bizzi DB is built on [Tauri](https://tauri.app), [React](https://react.dev), and [Rust](https://www.rust-lang.org). The wordmark uses [Geist Mono](https://vercel.com/font). The app also bundles Geist, JetBrains Mono, Inter, IBM Plex Sans, Fira Code, and Source Code Pro. All are under the SIL Open Font License.

## License

Released under the [MIT License](LICENSE).
