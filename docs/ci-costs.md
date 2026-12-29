# CI costs

Where GitHub Actions minutes go, and how to check. The `changes` job of each run says which jobs ran and why; [CONTRIBUTING.md](../CONTRIBUTING.md) has the rules.

## Measure

```sh
bun run ci:usage 2026-12-01 2026-12-31
```

It needs `gh`, signed in. Costs are GitHub's list price: $0.006 a minute on Linux, $0.010 on Windows and $0.062 on macOS, with every job rounded up to a whole minute. This repository is public, so standard runners are free and the list price measures work, not an invoice. To see what an account is really charged, compare `gross` and `net`:

```sh
gh auth refresh -h github.com -s user
gh api "users/MiguelBizzi/settings/billing/usage?year=2026&month=12" --jq '[.usageItems[] | select(.product | ascii_downcase == "actions")] | group_by(.repositoryName)[] | {repo: .[0].repositoryName, gross: (map(.grossAmount) | add), net: (map(.netAmount) | add)}'
```

## Baseline: 1 to 29 December 2026

| Measure | Value |
| --- | --- |
| Runs | 112 |
| List cost | $108.77: macOS $74.59, Windows $19.36, Linux $14.82 |
| Wait for a green pull request | median 13.1 min, 90th percentile 14.8 min |
| Tag to every platform published (v0.1.30 to v0.1.32) | 43 to 52 min |

The macOS build was 64% of the total and usually the last check to finish. Rust caching, added on 28 December, took it from about 12 minutes to about 5.

The wait runs from the start of the run to the end of `ci-required`, for runs that passed. Compare later numbers from the same command only.

If the macOS build goes back to about 12 minutes, its cache is gone: a new Rust version or GitHub's 10 GB limit does that. Only a run on `main` that is not skipped saves a new one, so it lasts until the next Cargo change or the next merge of a branch that was behind `main`.

## Adding a job or a trigger

Say in the pull request how many minutes it takes per run and on which system. A macOS minute costs as much as ten Linux minutes. Give the job a `timeout-minutes`, and make it depend on the narrowest area in `.github/scripts/changed-areas.sh` that can break it.
