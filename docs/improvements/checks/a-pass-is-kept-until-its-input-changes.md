---
title: "A test that passed is not run again until something it read changes"
doc_type: improvement
status: current
area: process
date: 2026-12-19
result: "second run of one crate's tests 38 s, then 4 s; of one browser spec 23 s, then 3 s"
---

# A test that passed is not run again until something it read changes

## The problem

One failure repeated everything that had already passed. First this cost unit and static checks,
where four runs of one day repeated every passed step. Later it cost up to 30 minutes of browser and
Rust steps.

## What we did

Each passed step is written down with a key: a hash of everything that can change its verdict. For a
unit test that is the test and what it imports; for a browser spec also the built app and its helper
programs; for a Rust crate its sources and those of the crates below it. A rerun skips a step whose
key is already there. Tests that measure time, passes after a retry and files that changed during
the run are never kept. The code is in `scripts/lib/ci/check-passes.mjs` and
`scripts/lib/ci/kept-passes/`.

## What it saved

Second run of one crate's tests 38 s, then 4 s; of one browser spec 23 s, then 3 s (2026-12-19, busy
machine).

## What we compared it with

A build system such as Bazel or Nx, refused: our scripts already held the keys.

## What it can miss, and when to go back

An input the key does not name: a file outside the repository, or a path put together while the test
runs. CI reads and writes no such record, so a pull request runs the affected lanes whole and a
release runs everything.

## Where the idea came from

Nx, [Skip unaffected e2e tests](https://nx.dev/docs/kb/skip-unaffected-e2e-tests), read for the
idea.

## Commits or pull requests

Commit `30220addd5` (unit and static steps, 2026-12-11); `d00cd31f67` (browser and Rust,
2026-12-19). Figures from `docs/specs/2026-12-19-fast-verification.md`.
