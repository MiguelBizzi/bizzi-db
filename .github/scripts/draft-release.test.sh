#!/usr/bin/env bash
# Usage: bash .github/scripts/draft-release.test.sh
set -euo pipefail

script="$(cd "$(dirname "$0")" && pwd)/draft-release.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir "$work/bin"

cat > "$work/bin/gh" <<'GH'
#!/usr/bin/env bash
case "$*" in
  *"--method POST"*) echo "$*" > "$FAKE/created"; echo '{"id":99}' ;;
  *"releases?per_page=100"*) [ ! -e "$FAKE/down" ] || { echo "HTTP 503" >&2; exit 1; }; cat "$FAKE/releases.json" ;;
  *) echo "unexpected: $*" >&2; exit 1 ;;
esac
GH
chmod +x "$work/bin/gh"
export PATH="$work/bin:$PATH" FAKE="$work" GITHUB_REPOSITORY=owner/app GH_TOKEN=unused
echo "What changed" > "$work/notes.md"

failures=0
expect() {
  local name="$1" want="$2" id="$3" creates="$4" tag="${5:-v2}" got=0 out created=no
  rm -f "$work/created"
  out="$(bash "$script" "$tag" abc123 "App v2" "$work/notes.md" 2> /dev/null)" || got=$?
  [ ! -e "$work/created" ] || created=yes
  if [ "$got" -eq "$want" ] && [ "$out" = "$id" ] && [ "$created" = "$creates" ]; then echo "ok   $name"; else
    echo "FAIL $name (exit $got, want $want; printed '$out', want '$id'; created: $created)"; failures=$((failures + 1)); fi
}

echo '[{"id":1,"tag_name":"v1"},{"id":3,"tag_name":"v20"}]' > "$work/releases.json"
expect "no release for the tag yet" 0 99 yes
grep -q 'draft=true' "$work/created" || { echo "FAIL the new release is not a draft"; failures=$((failures + 1)); }
grep -q 'prerelease=false' "$work/created" || { echo "FAIL a real release is marked as a prerelease"; failures=$((failures + 1)); }
expect "a rehearsal" 0 99 yes rehearsal-7
grep -q 'prerelease=true' "$work/created" || { echo "FAIL a rehearsal published by hand could become the latest release"; failures=$((failures + 1)); }
echo '[{"id":1,"tag_name":"v1"}] [{"id":2,"tag_name":"v2"}]' > "$work/releases.json"
expect "the release is on the second page" 0 2 no
echo '[{"id":2,"tag_name":"v2"},{"id":4,"tag_name":"v2"}]' > "$work/releases.json"
expect "two releases for the tag" 1 "" no
touch "$work/down"
expect "releases cannot be listed" 1 "" no

[ "$failures" -eq 0 ]
