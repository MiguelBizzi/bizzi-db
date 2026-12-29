#!/usr/bin/env bash
# Usage: require-green-main.sh <commit>
# Needs GH_TOKEN and GITHUB_REPOSITORY.
# Fails unless the test run of that commit on main passed. The weekly audit also reports ci-required on main but tests
# no code, so only runs started by a push count.
set -euo pipefail

commit="$1"
api="repos/$GITHUB_REPOSITORY/actions"

runs="$(gh api "$api/workflows/test.yml/runs?event=push&branch=main&head_sha=$commit" | jq -r '.workflow_runs[].id')"
if [ -z "$runs" ]; then
  echo "::error::No test run on main started for $commit. Only the commit a push to main ends on is tested, so release or rehearse from that one. Nothing was made public." >&2
  exit 1
fi
for id in $runs; do
  gate="$(gh api "$api/runs/$id/jobs?per_page=100" | jq -r '.jobs[] | select(.name == "ci-required") | .conclusion')"
  if [ "$gate" = success ]; then
    echo "ci-required passed on main for $commit"
    exit 0
  fi
done

echo "::error::ci-required has not passed on main for $commit. Nothing was made public. Once it is green, use Re-run failed jobs." >&2
exit 1
