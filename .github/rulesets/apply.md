# Repository rulesets

`main.json` and `tags.json` are the rulesets applied to this repository. Apply or update them with the GitHub CLI (an admin is needed):

```sh
gh api -X POST repos/MiguelBizzi/bizzi-db/rulesets --input .github/rulesets/main.json
gh api -X POST repos/MiguelBizzi/bizzi-db/rulesets --input .github/rulesets/tags.json
```

To change an existing ruleset, find its id with `gh api repos/MiguelBizzi/bizzi-db/rulesets --jq '.[] | {id,name}'` and use `-X PUT repos/MiguelBizzi/bizzi-db/rulesets/<id>`.

- `main` requires a pull request and two checks: `dco`, and `ci-required`, which in `.github/workflows/test.yml` waits for every other job except `unit-windows`. A job skipped because no changed file belongs to it counts as passed, so a README-only pull request is not held up. Do not list individual jobs here: a required check that never reports, because its job was renamed or turned into a matrix, hangs every pull request. Apply this file after the workflow change has merged, so the new check names exist before they are required. It requires 0 approvals while there is one maintainer, because GitHub does not let an author approve their own pull request; raise it to 1 when a second maintainer joins.
- The Windows job, `unit-windows`, is deliberately not required: `ci-required` does not wait for it, so it shows red without blocking the merge. It was left out while the Windows build was broken (issue 3, since closed). To require it, add it to `ci-required.needs` in `test.yml`.
- The Admin bypass is limited to pull requests, so an emergency merge is possible but a direct push is not.
- Release tags (`v*`) cannot be deleted, moved or force-updated. Creating them is allowed.
