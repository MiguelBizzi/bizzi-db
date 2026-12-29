#!/usr/bin/env bash
# Usage: bash .github/scripts/already-verified.test.sh
set -euo pipefail

script="$(cd "$(dirname "$0")" && pwd)/already-verified.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir "$work/bin" "$work/repo"

# Answers from runs.json and jobs.json, and logs each request.
cat > "$work/bin/gh" <<'GH'
#!/usr/bin/env bash
echo "$2" >> "$FAKE/requests"
[ ! -e "$FAKE/down" ] || { echo "HTTP 503" >&2; exit 1; }
case "$2" in
  *"/workflows/test.yml/runs?"*) cat "$FAKE/runs.json" ;;
  */runs/*/jobs*) cat "$FAKE/jobs.json" ;;
  *) echo "unexpected request: $2" >&2; exit 1 ;;
esac
GH
chmod +x "$work/bin/gh"
export PATH="$work/bin:$PATH" FAKE="$work" GITHUB_REPOSITORY=owner/app GH_TOKEN=unused

cd "$work/repo"
git init -q -b main
git config user.name "Ada"
git config user.email "ada@example.com"
git config commit.gpgsign false

commit() {
  local path="$1"
  mkdir -p "$(dirname "$path")"
  echo "$RANDOM$RANDOM" >> "$path"
  git add "$path"
  git commit -q -m "change $path"
}

runs() { printf '{"workflow_runs":[%s]}' "$1" > "$work/runs.json"; }
jobs() {
  local list="" name
  for name in "$@"; do list="$list${list:+,}{\"name\":\"${name%=*}\",\"conclusion\":\"${name##*=}\"}"; done
  printf '{"jobs":[%s]}' "$list" > "$work/jobs.json"
}
GREEN='{"id":7,"html_url":"https://example.com/runs/7","conclusion":"success","head_repository":{"full_name":"owner/app"}}'
FORK='{"id":7,"html_url":"https://example.com/runs/7","conclusion":"success","head_repository":{"full_name":"stranger/app"}}'
FRONTEND=("changes (main)=success" unit=success unit-linux=success unit-windows=success lint=success)
ALL=("${FRONTEND[@]}" "integration=success" "build (macos)=success" "web=success" "audit=success")

# Leaves HEAD on a merge of a branch that changed $1.
merge_branch() {
  git checkout -q -B main base
  git checkout -q -B topic
  commit "$1"
  git checkout -q main
  git merge -q --no-ff -m "Merge topic" topic
}
reset_api() { rm -f "$work/down" "$work/requests"; runs "$GREEN"; jobs "${ALL[@]}"; }

failures=0
expect() {
  local name="$1" want="$2" got=0
  git diff --name-only HEAD^1 HEAD > "$work/changed.txt"
  bash "$script" "$(git rev-parse HEAD)" "$work/changed.txt" > "$work/out" 2> "$work/err" || got=$?
  if [ "$got" -ne "$want" ]; then echo "FAIL $name (exit $got, want $want: $(cat "$work/err"))"; failures=$((failures + 1)); return; fi
  if [ "$want" -eq 0 ] && [ "$(cat "$work/out")" != "https://example.com/runs/7" ]; then
    echo "FAIL $name (printed '$(cat "$work/out")')"; failures=$((failures + 1)); return
  fi
  if [ "$want" -ne 0 ] && { [ "$got" -ne 1 ] || [ ! -s "$work/err" ]; }; then
    echo "FAIL $name (no reason given)"; failures=$((failures + 1)); return
  fi
  echo "ok   $name"
}

commit apps/desktop/src/App.tsx
git tag base

merge_branch crates/core/src/lib.rs; reset_api
expect "merge of an up-to-date branch with a green run" 0
if grep -q "head_sha=$(git rev-parse topic)&" "$work/requests"; then echo "ok   asks about the branch commit"; else echo "FAIL asks about the branch commit"; failures=$((failures + 1)); fi

merge_branch apps/desktop/src/App.tsx; reset_api; jobs "${FRONTEND[@]}" "integration=skipped" "build (macos)=skipped" "web=skipped" "audit=skipped"
expect "frontend change whose run skipped the Rust jobs" 0

git checkout -q -B main base; git checkout -q -B topic; commit crates/core/src/lib.rs
git checkout -q main; commit crates/mysql/src/lib.rs; git merge -q --no-ff -m "Merge topic" topic; reset_api
expect "main moved after the branch was cut" 1

git checkout -q -B main base; commit crates/core/src/lib.rs; reset_api
expect "squash commit with one parent" 1

merge_branch crates/core/src/lib.rs; echo edited >> crates/core/src/lib.rs; git commit -q -a --amend --no-edit; reset_api
expect "merge commit edited by hand" 1

merge_branch crates/core/src/lib.rs; reset_api; runs ""
expect "no successful pull request run" 1

merge_branch crates/core/src/lib.rs; reset_api; runs "$FORK"
expect "the run came from a fork" 1

merge_branch crates/core/src/lib.rs; reset_api; jobs "${FRONTEND[@]}" "integration=skipped" "build (macos)=success"
expect "crate change, but the run skipped integration" 1

merge_branch apps/web/src/App.tsx; reset_api; jobs "${FRONTEND[@]}"
expect "landing page change, but the run had no web job" 1

merge_branch crates/core/src/lib.rs; reset_api; jobs "changes (feat/base)=success" "${ALL[@]:1}"
expect "the pull request targeted another branch" 1

for path in Cargo.lock crates/core/Cargo.toml rust-toolchain.toml .cargo/config.toml; do
  merge_branch "$path"; reset_api
  expect "$path changed, so main must save a new cache" 1
done

merge_branch crates/core/src/lib.rs; reset_api; touch "$work/down"
expect "GitHub API fails" 1

merge_branch crates/core/src/lib.rs; reset_api; echo "<html>" > "$work/runs.json"
expect "GitHub API answers with something else" 1

[ "$failures" -eq 0 ]
