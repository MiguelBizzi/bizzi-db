#!/usr/bin/env bash
# Usage: bash .github/scripts/require-green-main.test.sh
set -euo pipefail

script="$(cd "$(dirname "$0")" && pwd)/require-green-main.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir "$work/bin"

# Honours the event filter, as GitHub does, so a query that forgot it would see the scheduled run.
cat > "$work/bin/gh" <<'GH'
#!/usr/bin/env bash
[ ! -e "$FAKE/down" ] || { echo "HTTP 503" >&2; exit 1; }
case "$2" in
  *"/workflows/test.yml/runs?"*"head_sha=abc123"*)
    case "$2" in
      *event=push*branch=main* | *branch=main*event=push*) jq '{workflow_runs: [.[] | select(.event == "push")]}' "$FAKE/runs.json" ;;
      *) jq '{workflow_runs: .}' "$FAKE/runs.json" ;;
    esac ;;
  */runs/*/jobs*) cat "$FAKE/jobs.json" ;;
  *) echo "unexpected request: $2" >&2; exit 1 ;;
esac
GH
chmod +x "$work/bin/gh"
export PATH="$work/bin:$PATH" FAKE="$work" GITHUB_REPOSITORY=owner/app GH_TOKEN=unused

failures=0
expect() {
  local name="$1" want="$2" event="$3" conclusion="$4" got=0
  if [ "$event" = none ]; then echo '[]' > "$work/runs.json"; else echo "[{\"id\":7,\"event\":\"$event\"}]" > "$work/runs.json"; fi
  echo "{\"jobs\":[{\"name\":\"unit\",\"conclusion\":\"success\"},{\"name\":\"ci-required\",\"conclusion\":$conclusion}]}" > "$work/jobs.json"
  bash "$script" abc123 > /dev/null 2>&1 || got=$?
  if [ "$got" -eq "$want" ]; then echo "ok   $name"; else echo "FAIL $name (exit $got, want $want)"; failures=$((failures + 1)); fi
}

expect "green run on main" 0 push '"success"'
expect "ci-required failed" 1 push '"failure"'
expect "ci-required still waiting" 1 push null
expect "only the scheduled audit ran" 1 schedule '"success"'
expect "no run for the commit" 1 none '"success"'
message="$(bash "$script" abc123 2>&1 || true)"
if [[ "$message" == *"No test run on main"* ]]; then echo "ok   a commit main never tested is named as such"; else
  echo "FAIL a commit main never tested is named as such"; failures=$((failures + 1)); fi
touch "$work/down"
expect "GitHub API fails" 1 push '"success"'

[ "$failures" -eq 0 ]
