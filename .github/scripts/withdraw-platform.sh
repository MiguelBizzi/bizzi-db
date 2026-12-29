#!/usr/bin/env bash
# Usage: withdraw-platform.sh <tag> windows|linux
# Needs GH_TOKEN. Deletes the release assets of a platform whose build failed. Assets that were never uploaded are not
# an error; one that could not be listed or deleted is.
set -euo pipefail

tag="$1"
platform="$2"
case "$platform" in
  windows) pattern='-setup\.exe(\.sig)?$' ;;
  linux) pattern='\.(deb|AppImage)(\.sig)?$|^SHA256SUMS' ;;
  *) echo "usage: withdraw-platform.sh <tag> windows|linux" >&2; exit 1 ;;
esac

if ! assets="$(gh release view "$tag" --json assets --jq '.assets[].name')"; then
  echo "::error::could not list the assets of $tag; delete its $platform assets by hand"
  exit 1
fi

failed=0
while IFS= read -r name; do
  [[ "$name" =~ $pattern ]] || continue
  if gh release delete-asset "$tag" "$name" -y; then
    echo "Deleted $name"
  else
    echo "::error::could not delete $name from $tag; delete it by hand"
    failed=1
  fi
done <<< "$assets"
exit "$failed"
