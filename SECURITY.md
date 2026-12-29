# Security

This document is the threat model and security posture for **Bizzi DB**, a local-only Tauri desktop Postgres client. There is no application backend or cloud API.

## Data flow

1. The React webview collects connection fields (including the password) and invokes Tauri commands.
2. Profile metadata (host, port, database, user, SSL, pool size, environment) and the public keys of trusted SSH servers are stored in `workspace.sqlite` under the OS app-data directory (`com.bizzidb.app`).
3. Passwords are never written to SQLite. When the system keychain is turned on in Settings, they are stored in it, keyed by connection id: macOS Keychain, Windows Credential Manager, or the Linux Secret Service keyring. Otherwise they go to a local `secrets.json` in the app-data directory (`0600` on Unix).
4. Live sessions keep a Postgres pool in process memory until disconnect.
5. User SQL and constructed DML run on the connected database with the privileges of that role.
6. Query history and saved SQL are persisted as plaintext in SQLite (full statement text).

## Trust boundary

The webview is privileged. Compromise of the UI (for example XSS) is equivalent to the connected database role, plus the ability to save keychain secrets on connection save. Controls: Content Security Policy, no HTML sinks, no shell/fs/http plugins, and an explicit IPC command allowlist.

The updater plugin is an approved exception to “no extra network plugins.” It uses its own Rust HTTPS client to fetch `latest.json` and installers from GitHub Releases. The webview CSP is unchanged (no `github.com` in `connect-src`). Artifacts are minisign-verified with the public key embedded in `tauri.conf.json` before install. `tauri-plugin-process` is allowed only for `allow-restart` after a verified install.

## Local files

On Unix (macOS and Linux), `Storage::open` sets the app-data directory to `0700` and `workspace.sqlite` to `0600`. On Windows the app-data folder relies on the user-profile ACL instead, which already limits it to the user, SYSTEM and administrators. The database itself is not encrypted at rest (SQLCipher is a future option). Other local OS users must not be able to read the file; a process running as the same user still can.

## Imported files

The import commands take no file path, only ids the app issued for files the user picked in the file dialog or dropped on the window. The app reads nothing else on their behalf, and only regular files. A file is limited to 50 MB, 100,000 rows and 4,096 columns.

File contents are not logged, and the app's own import errors carry no text from the file. Applying an import to a SQL database is recorded in query history like other SQL, with each entry cut to 2,000 characters, so it can hold values from the file, as can an error message from the server. On MongoDB history records only the number of documents.

## Transit

TLS is optional and the same three modes apply to PostgreSQL, MySQL, SQL Server, MongoDB, and Supabase. `Disabled` is plain TCP. `Require` is TLS that accepts any certificate. `Enabled` verifies the certificate chain and host name (which roots it trusts is listed below). New connections default SSL on for non-loopback hosts and off for `127.0.0.1` / `localhost` / `::1`. Disabling SSL for a remote host shows a warning in the connection form.

Under `Enabled`, the trusted roots depend on the database type:

- PostgreSQL, MySQL and SQL Server: the operating system's roots, through `native-tls` (Security.framework on macOS, SChannel on Windows, and on Linux an OpenSSL bundled with the app that reads the system's certificate store).
- MongoDB: Mozilla's, as shipped in `webpki-roots`, verified with rustls.
- Supabase: Mozilla's, as for MongoDB, plus Supabase's own root (below).

So a CA installed only on the machine (a corporate TLS proxy, say) is trusted for PostgreSQL, MySQL and SQL Server, but not for MongoDB or Supabase, whose root changes arrive with app releases.

Supabase signs its database and pooler certificates with its own root, which no system trusts. Supabase connections therefore also trust `crates/supabase/certs/prod-ca-2021.crt` ("Supabase Root 2021 CA"), the public certificate offered under Database Settings → SSL Configuration in the dashboard, copied unchanged. No other database type trusts it.

- SHA-256: `80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA`
- Valid until 2031-04-26. After that, `Enabled` fails for Supabase unless the server moves to a root already trusted, or a release ships the next one.

For Supabase with `Enabled`, the app verifies with rustls and its standard WebPKI verifier on every platform. The system verifier cannot be used: Apple's refuses Supabase's server certificates, which are valid for longer than 825 days. This path checks no revocation and does not use SCRAM channel binding (the password exchange is `SCRAM-SHA-256` inside the verified connection). Under `Require`, Supabase uses `native-tls`, as PostgreSQL does.

An SSH tunnel checks the server's host key before it sends the login. A key accepted in the app is stored per host and port in `workspace.sqlite`; without one, the app reads `~/.ssh/known_hosts` (exact and hashed names, not wildcards or certificate authorities) and never writes to it. An unknown key is shown as a SHA-256 fingerprint and needs the user's approval. A changed key stops the connection until the user confirms the replacement. The webview can only approve a key the app has just received from that server, by its fingerprint.

Over an SSH tunnel the app connects to `127.0.0.1`, so under `Enabled` the host name check fails for every database type whose certificate does not name that address, Supabase included.

## Accepted risks

- **Arbitrary SQL.** `query_execute` sends the statement as-is via `simple_query`, including multiple statements. That is the product.
- **Query history.** Full SQL text, including literals, is stored locally so history can be replayed. Do not put secrets in SQL if the workstation is shared.
- **Password in memory.** The pool config retains the password for the session lifetime so reconnects work. Zeroizing it while the pool is live has little value.

## Distribution

Installers and `latest.json` are published to public GitHub Releases by `.github/workflows/release.yml` on `v*` tags. Files stay in a draft release until every check has passed and `main` is green for the tagged commit. The app checks `https://github.com/MiguelBizzi/bizzi-db/releases/latest/download/latest.json` over HTTPS, verifies the minisign signature, then installs only after the user confirms in Settings. A failed verify or install leaves the running version in place.

Passive (startup) update checks that fail (403, 404, network, geo-blocks) stay silent. A manual check in Settings shows the error.

The updater public key is committed in `apps/desktop/src-tauri/tauri.conf.json`. The matching private key must live only in GitHub Actions (`TAURI_SIGNING_PRIVATE_KEY`, optional `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`). Vite `envPrefix` is `VITE_` only, so `TAURI_SIGNING_*` never reaches the frontend. Losing the private key bricks in-app updates for every installed build; do not regenerate it.

GitHub Actions secrets for a signed release:

- `TAURI_SIGNING_PRIVATE_KEY` / `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`
- Apple notarization: `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID`

Windows signing (Azure Trusted Signing), optional, used by the `build-windows` job:

- Secrets: `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, `AZURE_TENANT_ID`
- Repository variables: `AZURE_SIGNING_ENDPOINT`, `AZURE_SIGNING_ACCOUNT`, `AZURE_SIGNING_PROFILE`, and `WINDOWS_RELEASE_ENABLED` (`true` turns the job on; anything else skips it)

With none of the `AZURE_SIGNING_*` variables set, the Windows installer is published unsigned. Updates stay protected either way: the updater only installs packages signed with the minisign key above. With the variables set, the endpoint must match `https://<region>.codesigning.azure.net`, so a wrong variable cannot send the credentials to another host; a signing failure aborts the build, and the job fails unless the uploaded installer's Authenticode status is `Valid`. Setting only some of the variables or secrets fails the job instead of shipping unsigned. On any failure the `publish` job deletes the `*-setup.exe` assets and leaves `windows-x86_64` out of `latest.json`.

Linux packages, used by the `build-linux` job (repository variable `LINUX_RELEASE_ENABLED`; `true` turns the job on):

- Secrets, optional: `LINUX_GPG_PRIVATE_KEY` (armored private key of the release GPG key) and `LINUX_GPG_PASSPHRASE`
- Release key fingerprint: `<fingerprint — added by the maintainer>`; the public key is `docs/release-signing-key.asc`

Each release carries `SHA256SUMS` for the `.deb` and the AppImage. With the GPG secrets set, `SHA256SUMS.asc` is a detached signature with the release key; without them the checksums ship unsigned and the run shows a warning. The key is imported into a throwaway keyring on the runner and never printed. To verify a download, import the public key, check that its fingerprint matches the one above, then run `gpg --verify SHA256SUMS.asc SHA256SUMS && sha256sum -c --ignore-missing SHA256SUMS` in the download folder. The `.deb` itself is not signed: `dpkg` does not verify package signatures. In-app updates on Linux use the same minisign key as macOS and Windows, so an update is never installed without a valid signature, whatever the GPG setup. Before the packages are published, the job checks their control file and desktop entries and launches both under Xvfb; on any failure the `publish` job deletes the `.deb`, AppImage, their `.sig` files and `SHA256SUMS*`, and leaves the `linux-*` keys out of `latest.json`.

Bundle id `com.bizzidb.app` is locked after the first public install (app-data path, keychain service, updater identity).

### Future monetization

There is still no application backend. If licensing or subscriptions are added later, validation belongs in the Rust IPC layer (same trust model as `validate_save_input`), with Settings as the UI. That would be the first extra network trust boundary besides the updater. No license crate or vendor is wired today.

## Reporting

Please report vulnerabilities privately, never in a public issue. This applies especially to credential or data-exposure bugs.

Use [Report a vulnerability](https://github.com/MiguelBizzi/bizzi-db/security/advisories/new) on the repository's Security tab. Only the maintainer can see the report.

- **Supported versions:** only the latest release receives security fixes.
- **Response:** expect an acknowledgement within 7 days.
- **Disclosure:** please give us a reasonable chance to ship a fix before you disclose the issue publicly. Reporters are credited in the advisory unless they prefer otherwise.

## Distribution checklist (when shipping)

- Signed and notarized macOS builds (universal); Windows x64 installer, signed with Azure Trusted Signing when configured; Linux x86_64 `.deb` and AppImage with `SHA256SUMS`
- Tauri updater with signed artifacts on every platform; public key in app config
- Release CI for all three platforms; never expose `TAURI_SIGNING_*` to the Vite frontend (`envPrefix` is `VITE_` only)
- MSRV is 1.88. Aligning the Rust `tauri` crate with `@tauri-apps/api` (~2.11) is still optional.
- Optional later: SQLCipher for `workspace.sqlite`, custom CA / mTLS, hostname verification beyond `SslMode::Require`
