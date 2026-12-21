---
title: "A merged lockfile is installed before its checks run"
doc_type: improvement
status: current
area: process
date: 2026-12-21
result: "two false failures in one day, each costing a rerun; none since the install step"
---

# A merged lockfile is installed before its checks run

## The problem

`pnpm integration:add` merged a slice that moved packages to new majors, then ran the slice checks
on the merged tree while `node_modules` still held the old versions. `pnpm typecheck` failed on
`fast-check` 4.9 types for code written against 5.0, a failure that said nothing about the slice.
The same day a local app build failed the same way: the Tauri crates had moved to 2.13 while the
installed npm packages were still 2.11.

## What we did

`installAfterMerge` in `scripts/landing/integration.mjs` names the install a merge needs:
`pnpm install --frozen-lockfile --offline` when the merged paths include `package.json`,
`pnpm-lock.yaml` or `pnpm-workspace.yaml`, and nothing otherwise. `add` runs it before the slice
checks, and `pr` runs it after merging `origin/main`. `--offline` works because the slice's own
worktree has already put the new packages in the shared store.

## What it saved

On 2026-12-21 the `chore/npm-latest` merge failed its checks once before a manual install, and the
next run passed all 13 checks. Each false failure costs a rerun of about two minutes and a reader
who first suspects the slice. The test in `scripts/landing/integration.test.mjs` fails when `add`
skips the install.

## What we compared it with

Installing on every `add`: it would cost a few seconds even when no manifest changed, and it would
hide which merges need it. Telling the lead to install by hand: that is what failed twice.

## What it can miss, and when to go back

A slice that needs a package missing from the shared store fails at `--offline`, with pnpm's own
message. That happens only if the slice was never installed in its own worktree.

## Where the idea came from

The two failures of 2026-12-21.

## Commits or pull requests

The commit that adds `installAfterMerge`.
