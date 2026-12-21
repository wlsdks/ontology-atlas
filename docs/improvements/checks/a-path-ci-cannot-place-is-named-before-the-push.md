---
title: "A path CI cannot place is named before the push"
doc_type: improvement
status: current
area: process
date: 2026-12-21
result: "not measured; it would have caught the one landing train this defect failed, with a test that runs in about 5 s"
---

# A path CI cannot place is named before the push

## The problem

CI plans its jobs from the paths a change touches. A path its planner has no place for makes the
plan run everything, and the planner's own test fails so that someone gives the path a place. The
local selector, `pnpm checks:changed`, did not know this: for a new file at the repository root it
named three general checks, all of which passed. On 2026-12-21 a pull request that added
`.cargo/config.toml` was green locally and failed its landing train on that planner test.

## What we did

The planner's list of known paths moved to `scripts/lib/check-rules/ci.mjs` as `PLANNED_PATHS`,
and the planner reads it from there. One selector rule is built from the same list: a changed path
outside it is told to run `pnpm test:ci:impact`, with a reason that says to add the path to the
list. `.cargo/config.toml` is on the list now, and it is an input of the Rust lint commands.

## What it saved

Not measured. The failed train cost one CI run and a second landing; the test that would have
said so locally ran in 4.5 s in that CI run.

## What we compared it with

A rule for every root file and every folder outside a hand-written folder list. It also fired for
`README.md` and `package.json`, which the planner already places, and it kept a second copy of
the folder names.

## What it can miss, and when to go back

The rule says that a path has a place, not that the place is right: a new file inside a known
folder such as `scripts/` can still start too few jobs. The planner's other tests cover that.

## Where the idea came from

This repository's rule that a CI failure after a green local run is a defect of the local
selector, and the failed run itself.

## Commits or pull requests

The commit that adds this file.
