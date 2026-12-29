#!/usr/bin/env bash
# Usage: bash .github/scripts/withdraw-platform.test.sh
set -euo pipefail

script="$(cd "$(dirname "$0")" && pwd)/withdraw-platform.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir "$work/bin"

cat > "$work/bin/gh" <<'GH'
#!/usr/bin/env bash
case "$1 $2" in
  "release view") [ ! -e "$FAKE/no-list" ] || exit 1; cat "$FAKE/assets" ;;
  "release delete-asset")
    [ "$4" != "$(cat "$FAKE/stuck" 2>/dev/null)" ] || exit 1
    grep -Fxv "$4" "$FAKE/assets" > "$FAKE/left" || true
    mv "$FAKE/left" "$FAKE/assets" ;;
  *) echo "unexpected: $*" >&2; exit 1 ;;
esac
GH
chmod +x "$work/bin/gh"
export PATH="$work/bin:$PATH" FAKE="$work" GH_TOKEN=unused

MAC="App_1_universal.app.tar.gz App_1_universal.app.tar.gz.sig App_1_universal.dmg latest.json"
WINDOWS="App_1_x64-setup.exe App_1_x64-setup.exe.sig"
LINUX="App_1_amd64.AppImage App_1_amd64.AppImage.sig App_1_amd64.deb App_1_amd64.deb.sig SHA256SUMS SHA256SUMS.asc"

failures=0
expect() {
  local name="$1" platform="$2" want="$3" left="$4" got=0
  bash "$script" v1 "$platform" > /dev/null 2>&1 || got=$?
  if [ "$got" -eq "$want" ] && [ "$(tr '\n' ' ' < "$work/assets")" = "${left:+$left }" ]; then echo "ok   $name"; else
    echo "FAIL $name (exit $got, want $want; left: $(tr '\n' ' ' < "$work/assets"))"; failures=$((failures + 1)); fi
}
upload() { tr ' ' '\n' <<< "$1" > "$work/assets"; }

upload "$MAC $WINDOWS $LINUX"; expect "windows only" windows 0 "$MAC $LINUX"
upload "$MAC $WINDOWS $LINUX"; expect "linux only, with its checksums" linux 0 "$MAC $WINDOWS"
upload "$MAC"; expect "nothing was uploaded" windows 0 "$MAC"
upload "$MAC $WINDOWS"; expect "unknown platform" macos 1 "$MAC $WINDOWS"
upload "$MAC $WINDOWS"; echo App_1_x64-setup.exe > "$work/stuck"
expect "one asset cannot be deleted, the others still are" windows 1 "$MAC App_1_x64-setup.exe"
rm "$work/stuck"; upload "$MAC $WINDOWS"; touch "$work/no-list"
expect "assets cannot be listed" windows 1 "$MAC $WINDOWS"

[ "$failures" -eq 0 ]
