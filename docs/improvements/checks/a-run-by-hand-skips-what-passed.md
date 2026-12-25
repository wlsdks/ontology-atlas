---
title: "A test run by hand skips what already passed"
doc_type: improvement
status: current
area: process
date: 2026-12-25
result: "running every unit test again after one edit takes 170 to 204 s of processor time instead of 515"
---

# A test run by hand skips what already passed

## The problem

The processor filled up while several agents worked. A log of every heavy command for ten minutes
found 2,575 s of processor time in 68 commands, 41% of it Vitest. Most of that was runs an agent
started itself over whole folders, up to 315 s each. `pnpm checks:changed` had skipped steps that
passed on the same inputs for a week; `vitest run` knew nothing of it.

## What we did

- A run over folders leaves out each file that passed before with the same imports, setup, packages
  and settings, and says how many (`scripts/ci/vitest-kept-files.mjs`). A file named by its path
  always runs.
- Half of the test time had no key, because a helper starts our `site-data` program. The key now holds
  what that program is built from (`scripts/lib/ci/check-passes.mjs`). The share without a key fell
  from 812 s to 278 s of 1,637.

## What it saved

Processor time of `vitest run src`, 1,795 files, on an 18-core Mac in use, one run each:

| Since the last pass | Before | After |
|---|---|---|
| Nothing changed | 515 s | 102 s |
| The chat panel | 515 s | 170 s |
| One file of the map's model | 515 s | 204 s |
| A helper that 814 files use | 515 s | 429 s |

A fault planted in the source ran its test again, which failed twice in a row: a failure is never
kept.

## What we compared it with

`vitest --changed` runs what differs from a commit, so it repeats every pass since that commit.

## What it can miss, and when to go back

An input the key does not name: a path put together while the test runs, the time of day. A test that
fails one time in many is run less often here. CI skips nothing. Set `ATLAS_RUN_EVERY_TEST=1`, or
remove `sort` from `scripts/ci/vitest-shard-sequencer.mjs`.

## Where the idea came from

Our own kept passes, `a-pass-is-kept-until-its-input-changes.md`.

## Commits or pull requests

The commit that adds this file.
