# Contributing to Bizzi DB

Thanks for helping. This guide takes you from a fresh clone to a pull request. By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md). How decisions are made is described in [GOVERNANCE.md](GOVERNANCE.md).

## Prerequisites

- [Bun](https://bun.sh) 1.3 or later
- [Rust](https://rustup.rs) 1.88 or later
- [Docker](https://www.docker.com), for the local test database
- The `openssl` command on your `PATH`; the TLS tests in `bun run test` make their certificates with it
- On Windows and Linux, extra system packages are needed to build. [Development in the README](README.md#development) lists them.

## Set up

```sh
bun install
bun run db:up   # Postgres on 127.0.0.1:5433 (postgres/postgres) and MySQL 8.4 on 127.0.0.1:3307 (root/mysql)
bun run dev     # launch the desktop app
```

## Run the tests

```sh
bun run test       # frontend and Rust unit tests
bun run test:app   # builds the frontend and tests the Tauri crate; run after touching src-tauri
bun run test:all   # also runs the Postgres integration tests; needs bun run db:up
```

Run `bun run test` before you open a pull request. Run `bun run test:all` when you touch the Postgres session, preview, introspection or the docker seed.

## Project rules

These live in [`.claude/rules/`](.claude/rules/) and apply to every change:

- [Tests first](.claude/rules/tdd-testing.md): a new feature starts with a failing test, and a bug fix starts with a test that reproduces the bug. Tests sit next to the code they cover.
- [Secure coding](.claude/rules/secure-coding.md): passwords live only in the OS keychain, constructed SQL quotes identifiers and escapes literals, and the Tauri allowlist stays tight.
- [Menu items and shortcuts](.claude/rules/menu-and-shortcuts.md): every feature a user can start is reachable from the menu bar and has a keyboard shortcut.
- [Comments](.claude/rules/comments.md): comment the why, not the what.

## Commits and sign-off

Sign off every commit with `git commit -s`. This adds a `Signed-off-by` line certifying that you wrote the change, or have the right to submit it, under the project's MIT license, as described in the [Developer Certificate of Origin](https://developercertificate.org/). There is no CLA to sign. `bun install` turns on a git hook (`.githooks/prepare-commit-msg`) that adds the line for you, so a plain `git commit` is enough. A check on each pull request fails when a commit is missing its sign-off, for example when the hook is not installed. `git rebase --signoff origin/main` fixes the commits.

Pull request titles in [Conventional Commits](https://www.conventionalcommits.org/) style (`fix(grid): keep scroll position`) are appreciated but not enforced.

## Changelog

For a change users will notice, add a line under `## [Unreleased]` in [`CHANGELOG.md`](CHANGELOG.md), in the `New`, `Better` or `Fixed` section. Write for people who use the app, not for people who read commits. Keep it to one short line; the limits are in [the changelog rules](.claude/rules/changelog.md).

## Open a pull request

1. For a new feature, open an issue first so we can agree on the shape before you build it. Bug fixes can go straight to a pull request.
2. Branch from `main`, make your change, and keep it focused on one thing.
3. Open a pull request against `main` and fill in the template. CI runs only what your change touches (see below) and always runs the sign-off check.

### What CI runs

The `changes` job in `.github/workflows/test.yml` compares your pull request with `main`. Its summary on the run page lists each area, whether it runs, and the first file that made it run. The rules are in `.github/scripts/changed-areas.sh`, and `areaGraph.test.ts` beside it fails when one project starts reading a file of another that the rules do not cover.

| You changed | Runs |
| --- | --- |
| `apps/desktop/src`, `apps/desktop/public`, `packages` | Desktop tests on Linux and Windows, lint; also the landing page job for `packages/i18n` and the desktop locales |
| The rest of `apps/desktop`, `crates`, `docker`, Cargo files | The same, plus the macOS build and the database integration tests; also the dependency audit when `Cargo.toml`, `Cargo.lock` or `.cargo` at the root changed |
| `apps/web`, `CHANGELOG.md` | Landing page lint, tests and build |
| `package.json`, `bun.lock` at the root | Everything |
| `turbo.json`, `tsconfig.json` | Everything except the audit |
| Only docs, `*.md`, `assets`, issue templates | Nothing but the sign-off check |
| Workflows, CI scripts, or a path no rule knows | Everything |

The `ci-required` check is green when every job it waits for passed; jobs that had nothing to check are skipped. It does not wait for `unit-windows`, so a Windows failure shows red without blocking the merge. The dependency audit (`cargo audit` and `bun audit`) also runs every Monday, because new advisories appear against dependencies you have not touched.

After a merge, the run on `main` skips the jobs when your pull request already tested exactly the same code: the branch contained the tip of `main`, the jobs it needs passed, and no Cargo file changed. Its summary links the run that did the testing, or says why everything ran again. The rules are in `.github/scripts/already-verified.sh`.

## Questions and bugs

Use [GitHub issues](https://github.com/MiguelBizzi/bizzi-db/issues). Report security problems privately, as described in [SECURITY.md](SECURITY.md).
