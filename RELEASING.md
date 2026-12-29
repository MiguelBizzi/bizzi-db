# Releasing Bizzi DB

Ship from `main` with a version bump and a `v*` tag. Cursor follows [`.cursor/rules/cut-release.mdc`](.cursor/rules/cut-release.mdc) when you ask to cut a release. `main` is protected, so the bump goes through a pull request.

1. Branch `release/vX.Y.Z` from `main`. Set the same semver in `Cargo.toml` (`workspace.package.version`), `apps/desktop/src-tauri/tauri.conf.json`, `package.json`, and `apps/desktop/package.json`.
2. In [`CHANGELOG.md`](CHANGELOG.md), turn `## [Unreleased] - Title` into `## [X.Y.Z] - YYYY-MM-DD - Title` (or add that section at the top if there is no Unreleased one). Write what a user would notice, not commit messages, and cut the section down to the [changelog rules](.claude/rules/changelog.md). Then run `bun run changelog:generate` and commit the regenerated `apps/web/src/lib/changelog.data.ts` and `apps/desktop/src/lib/changelog.data.ts`. The desktop copy is what the What's New drawer shows after an update. A test fails if that file is stale or if the newest entry does not match the version in `package.json`. The landing page reads the live version from GitHub, so only the notes need writing.
3. Open a pull request, wait for the checks, and merge it.
4. Tag the merged commit and push the tag:
   ```sh
   git switch main && git pull
   git tag -a v0.1.1 -m "v0.1.1"
   git push origin v0.1.1
   ```
5. [`.github/workflows/release.yml`](.github/workflows/release.yml) does the rest, in about 25 minutes. Nothing is public until the last step.
   - `prepare` takes the `CHANGELOG.md` section for the tag as the release notes and creates a **draft** release. It fails before anything is built when the section is missing or empty, or when the tag does not match the version in `tauri.conf.json`. Tags must be plain `vX.Y.Z`.
   - `build-macos`, `build-windows` and `build-linux` run side by side and upload to the draft.
     - `build-macos` builds and signs a universal DMG, re-styles and re-signs it (`assets/brand/dmg/brand-dmg.sh`) and verifies both the file and the uploaded asset (`verify-dmg.py`).
     - `build-windows` runs only while the repository variable `WINDOWS_RELEASE_ENABLED` is `true`. It builds the NSIS installer. With the Azure signing variables set, it signs the installer with Azure Trusted Signing and fails unless the uploaded installer's Authenticode signature is `Valid`; a signing failure aborts the build. With none of them set, the installer ships unsigned and the run shows a warning. Setting only some of them fails the job before the build.
     - `build-linux` runs only while `LINUX_RELEASE_ENABLED` is `true`. It builds the `.deb` and AppImage on `ubuntu-22.04`, downloads the uploaded packages, checks their control file and desktop entries (`verify-linux-bundle.ts`) and launches both under Xvfb; each must still be running after 20 seconds. It then uploads `SHA256SUMS` for the two packages, with a detached `SHA256SUMS.asc` when the GPG secrets are set.
   - `publish` runs once macOS has built, whatever happened to the other two. It deletes the assets of a platform that failed, requires `ci-required` to have passed on `main` for the tagged commit, writes `latest.json` for the platforms that built, and makes the release public.

   If a job fails, fix the cause and use **Re-run failed jobs**; do not retag. After a failed Windows or Linux build the other platforms are already public, and the re-run adds the missing one. After a failed macOS build or a red `main`, the release is still a draft. Never use **Re-run all jobs** once the release is public: it replaces the files people are downloading, and updates fail until `latest.json` is written again.

Pushing `main` without a tag does not ship. Published `v*` tags are immutable: do not retag, move or delete one. Do not regenerate the updater signing key. Do not change the bundle id `com.bizzidb.app` after the first public install.

To rehearse, use Actions → release → **Run workflow**. It builds, signs and checks everything into a draft called "Release rehearsal", without a tag, and never makes it public. Look at the files, then delete the draft. Run it from `main`, once its checks are green: `publish` refuses a commit `main` did not test. Do this after a change to `release.yml` is merged.

To try a build without offering it to installed apps, mark the GitHub Release as a **prerelease**. Installed copies only follow the latest non-prerelease.

Required GitHub Actions secrets and variables are listed in [`SECURITY.md`](SECURITY.md).

## Windows releases

Set the repository variable `WINDOWS_RELEASE_ENABLED` to `true` to publish Windows. Until then `build-windows` is skipped and releases are macOS only.

Without the Azure signing setup below, the installer is unsigned. In-app updates still work and are still verified: the updater checks every update against the minisign key in `tauri.conf.json`, which has nothing to do with Authenticode. The cost is on the first install: Windows SmartScreen shows "Windows protected your PC" for an installer downloaded in a browser, and the user picks **More info → Run anyway**.

### Optional: Azure Trusted Signing

Public Trust certificates are only issued to organizations in some countries and to individual developers in the US and Canada (see Microsoft's Artifact Signing quickstart). Setting the variables below switches the job to signed releases with no other change.

1. Create an Azure Trusted Signing account and certificate profile (public trust). Identity validation takes days; start first.
2. Create an Entra app registration with the "Trusted Signing Certificate Profile Signer" role on the profile.
3. Add the GitHub secrets `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, `AZURE_TENANT_ID`, and the repository variables `AZURE_SIGNING_ENDPOINT` (for example `https://eus.codesigning.azure.net`), `AZURE_SIGNING_ACCOUNT`, `AZURE_SIGNING_PROFILE`.
4. The existing `TAURI_SIGNING_PRIVATE_KEY` and password are reused for the Windows updater signature.
5. Set all three variables and all three secrets together. With only some of them set, `build-windows` fails instead of shipping an unsigned build.

## Linux releases

Set the repository variable `LINUX_RELEASE_ENABLED` to `true` to publish Linux. Until then `build-linux` is skipped and releases carry no Linux packages. Phase 1 ships a `.deb` and an AppImage for x86_64 only.

One-time setup, before the first Linux release:

1. Generate a release GPG key: `gpg --quick-gen-key "Bizzi DB Releases <…>" ed25519 sign 3y`. Add the secrets `LINUX_GPG_PRIVATE_KEY` (the armored private key, `gpg --armor --export-secret-keys <fingerprint>`) and `LINUX_GPG_PASSPHRASE`. Publish the public key as `docs/release-signing-key.asc` and its fingerprint in [`SECURITY.md`](SECURITY.md). Without the secrets, `SHA256SUMS` ships unsigned and the run shows a warning.
2. The existing `TAURI_SIGNING_PRIVATE_KEY` and password are reused for the Linux updater signatures.

Turning Linux on. Releases take plain `vX.Y.Z` tags only, every release is published as the latest one, and installed apps update from `releases/latest/download/latest.json`, so there is no prerelease to try Linux on first. Follow [`docs/linux-verification.md`](docs/linux-verification.md):

1. Before any tag, run the `linux-bundle` workflow (Actions → linux-bundle → Run workflow) on the release branch. It builds the `.deb` and AppImage without signing or publishing anything, runs the same package checks and Xvfb launch as `build-linux`, and uploads both packages as an artifact. Do the hands-on checklist with them. GitHub only offers **Run workflow** once the workflow file is on `main`; after that it runs on any branch.
2. When the checklist passes, set `LINUX_RELEASE_ENABLED=true` just before tagging a normal `vX.Y.Z` release.
3. In-app updates are tested on the next plain release: install the first Linux release's `.deb` and AppImage, accept the update when the next release ships, and record the result in the checklist then.
4. If `build-linux` fails on that first run, `publish` deletes the Linux packages and their checksums and leaves the `linux-*` keys out of `latest.json`; macOS and Windows are published. Set `LINUX_RELEASE_ENABLED` back to `false` until the fix is merged, and ship Linux with a later release. Never retag.
