#!/usr/bin/env bash
# Usage: already-verified.sh <commit> <file listing its changed paths>
# Needs GH_TOKEN and GITHUB_REPOSITORY.
# Exits 0 and prints the URL of a pull request run when that run already tested exactly what this merge to main holds.
# Exits 1 with the reason on stderr otherwise, which includes every error: the caller then runs everything.
set -euo pipefail

commit="$1"
changed="$2"
scripts="$(cd "$(dirname "$0")" && pwd)"

refuse() {
  echo "$1" >&2
  exit 1
}

read -r -a parents <<< "$(git show -s --format=%P "$commit")"
[ "${#parents[@]}" -eq 2 ] || refuse "not a merge of one branch"
base="${parents[0]}"
head="${parents[1]}"
git merge-base --is-ancestor "$base" "$head" || refuse "main had commits the branch did not contain"
[ "$(git rev-parse "$commit^{tree}")" = "$(git rev-parse "$head^{tree}")" ] || refuse "the merge differs from the branch"

# These change the rust-cache key, and only runs on main save caches.
if grep -Eq '(^|/)Cargo\.(toml|lock)$|^rust-toolchain\.toml$|^\.cargo/' "$changed"; then
  refuse "Cargo files changed, so main has to save new caches"
fi

areas="$(bash "$scripts/changed-areas.sh" < "$changed" 2> /dev/null)" || refuse "could not list the changed areas"
# A pull request into another branch tests a merge with that branch, which is not what main holds. The run API does not
# say which branch it was, so test.yml puts it in this job's name.
needed=("changes (main)")
while IFS= read -r area; do
  case "$area" in
    desktop=true) needed+=("unit" "unit-linux" "unit-windows" "lint") ;;
    rust=true) needed+=("integration" "build (macos)") ;;
    web=true) needed+=("web") ;;
    deps=true) needed+=("audit") ;;
    *=false) ;;
    *) refuse "no jobs are listed here for $area" ;;
  esac
done <<< "$areas"

api="repos/$GITHUB_REPOSITORY/actions"
found="$(gh api "$api/workflows/test.yml/runs?event=pull_request&head_sha=$head&status=success")" \
  || refuse "could not list the pull request runs"
# A fork can change the workflow its own run used, so only runs from this repository count.
runs="$(jq -r --arg repo "$GITHUB_REPOSITORY" \
  '.workflow_runs[] | select(.conclusion == "success" and .head_repository.full_name == $repo) | "\(.id) \(.html_url)"' \
  <<< "$found")" || refuse "could not read the pull request runs"
[ -n "$runs" ] || refuse "no successful pull request run for $head"

# The rules may have skipped a job main needs, so they are checked one by one.
missing=""
while read -r id url; do
  jobs="$(gh api "$api/runs/$id/jobs?per_page=100")" || refuse "could not list the jobs of run $id"
  passed="$(jq -r '.jobs[] | select(.conclusion == "success") | .name' <<< "$jobs")" || refuse "could not read the jobs of run $id"
  missing=""
  for job in "${needed[@]}"; do
    grep -Fxq "$job" <<< "$passed" || missing="$missing${missing:+, }$job"
  done
  if [ -z "$missing" ]; then
    echo "$url"
    exit 0
  fi
done <<< "$runs"
refuse "the pull request run did not pass: $missing"
