---
description: Keep CHANGELOG.md short, high level and written for users
alwaysApply: true
---

# Changelog

`CHANGELOG.md` is read by users on the website, in What's New and on GitHub Releases. It is a summary to scan, not a record of the work. Git history and pull requests hold the detail.

## Limits

Enforced by `apps/web/src/lib/changelog.test.ts`:

- Title: 40 characters.
- Summary: one sentence, 120 characters.
- At most 6 bullets per release.
- Each bullet: one line, 100 characters.

## What goes in

- Only what a user would notice. Leave out refactors, tests, CI, dependencies and docs.
- One bullet per feature, not one per option, button or edge case.
- Headline features first. Merge small related changes into one bullet, and drop the minor ones.
- A fix names the symptom the user saw, not the cause.

## How to write it

- Plain words and short sentences. No marketing language, no long dashes.
- No internals: file paths, library names, error codes, how it was built.
- A shortcut or a required user action (such as getting past an install warning) is worth keeping. Instructions for using a feature are not.

| Too much | Enough |
|---|---|
| Find is now a floating panel with a live match counter, previous and next buttons, match case, whole word and regular expression toggles, and a replace row. | New find and replace panel in the SQL editor. |

## Before adding a bullet

Read what is already under `## [Unreleased]`. Extend or merge an existing bullet instead of adding another. At the limit, cut the least important one; never raise the limit to fit.
