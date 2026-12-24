---
title: "Slow checks run once when several branches are built side by side"
doc_type: improvement
status: current
area: process
date: 2026-12-19
result: "not measured as a whole; the same files had been checked three times, in 14.8, 8.1 and 5.3 minutes"
---

# Slow checks run once when several branches are built side by side

## The problem

One change was checked by its worker, by the lead and again when it joined the integration branch:
14.8, 8.1 and 5.3 minutes for the same files on 2026-12-19. Each run started from nothing.

## What we did

A worker's branch runs only the light checks: static checks, all contract tests, the unit tests
nearest to its files (since 2026-12-24, see `far-tests-are-left-to-ci.md`), and the tests of the Rust
crates it touched. The run names in one line what it leaves out. After all
branches have joined, `pnpm integration:pr` runs the slow checks once on the joined tree: browser
specs, builds and the rest. The list of what waits is `leftForIntegration` in
`scripts/lib/ci/check-steps.mjs`.

## What it saved

Not measured as a whole. The three figures above say what one change cost before; the second and
third runs no longer repeat the slow part.

## What we compared it with

Running everything on each branch, which was the state before. Running nothing on each branch,
refused: a type or lint error would then be found only after the join, and an earlier one found that
late had cost a ten-minute rerun.

## What it can miss, and when to go back

A slow check's failure is found later, and then one of several branches caused it. Return to a run
per branch for a class of failure that keeps arriving late.

## Where the idea came from

Our own count of who ran what; no outside source.

## Commits or pull requests

The cost table is in `docs/specs/2026-12-19-fast-verification.md`. Pull request 4685.
