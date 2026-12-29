#!/usr/bin/env bash
# Usage: draft-release.sh <tag> <commit> <title> <notes-file>
# Needs GH_TOKEN and GITHUB_REPOSITORY. Prints the id of the release for the tag, creating a draft when there is none.
# GitHub accepts several drafts for one tag, so a failed lookup must stop here and never count as "none yet": the builds
# would upload to one draft and publish would read another.
set -euo pipefail

tag="$1"
commit="$2"
title="$3"
notes="$4"
api="repos/$GITHUB_REPOSITORY/releases"
# Installed apps only follow the latest release, which a prerelease never is, even when someone publishes it by hand.
case "$tag" in rehearsal-*) prerelease=true ;; *) prerelease=false ;; esac

ids="$(gh api --paginate "$api?per_page=100" | jq -r --arg tag "$tag" '.[] | select(.tag_name == $tag) | .id')"
case "$ids" in
  "") gh api --method POST "$api" -f tag_name="$tag" -f target_commitish="$commit" -f name="$title" -F draft=true \
    -F prerelease="$prerelease" -F body=@"$notes" | jq -er .id ;;
  *$'\n'*) echo "::error::more than one release exists for $tag; delete the extra drafts by hand" >&2; exit 1 ;;
  *) echo "$ids" ;;
esac
