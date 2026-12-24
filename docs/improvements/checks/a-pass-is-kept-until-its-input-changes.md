---
title: "A test that passed is not run again until something it read changes"
doc_type: improvement
status: current
area: process
date: 2026-12-19
result: "second run of one crate's tests 38 s, then 4 s; of one browser spec 23 s, then 3 s; of 51 browser specs 426 s, then 329 s"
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

Later that day browser passes had stopped being kept. A new shared helper, which starts whatever
program its caller names, was read as a program no key can hold, and 132 of 190 specs import it. Now
the caller is judged, not the helper, and each run prints why a spec has no key. Two rules became
stricter: a spec that loops over frames, or imports a helper that measures them, is never kept. A
test fails when a shared helper takes the key of its specs again.

## What it saved

Second run of one crate's tests 38 s, then 4 s; of one browser spec 23 s, then 3 s (2026-12-19, busy
machine).

Specs that can be kept: 11 of 190 before the repair, 124 after. A step of 51 spec files kept 2 before
and 20 after; its second run took 329 s instead of 426 s, without the wait for a turn. The other 31
ran again: 30 sample time or frames, or are listed as doing so, and one starts its own program. With
a fault planted in the app, the 20 ran again, one failed and 19 were kept.

## What we compared it with

A build system such as Bazel or Nx, refused: our scripts already held the keys.

## What it can miss, and when to go back

Until 2026-12-24 a unit test's key left out two inputs: the setup files the configuration names as text,
and the packages that are installed. An input the key does not name can still exist: a file outside the repository, or a path put together while the test
runs. A changed source of the app changes the built app, so every browser spec runs again. CI reads and writes no such record, so a pull request runs the affected lanes whole and a
release runs everything.

## Where the idea came from

Nx, [Skip unaffected e2e tests](https://nx.dev/docs/kb/skip-unaffected-e2e-tests), read for the
idea.

## Commits or pull requests

Commit `30220addd5` (unit and static steps, 2026-12-11); `d00cd31f67` (browser and Rust,
2026-12-19). Figures from `docs/specs/2026-12-19-fast-verification.md`.
