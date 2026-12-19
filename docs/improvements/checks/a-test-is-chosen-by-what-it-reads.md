---
title: "A test is chosen by what it reads, not only by what it imports"
doc_type: improvement
status: current
area: process
date: 2026-12-19
result: "every disk read of the 1,590 unit test files is named; a change runs a few tests more"
---

# A test is chosen by what it reads, not only by what it imports

## The problem

CI runs the unit tests a change can reach, and it found them through imports. A test that opens a
file itself shows no import. A broken font list in `app/styles/lang-cjk.css` ran no test of it, and
a change to most of the Rust code behind the map ran none of the tests that ask that code.

## What we did

A test that opens files names them somewhere: in its own text or in a helper it uses. The planner
now reads those names as well as the imports. For the program that draws the map, it asks the build
which Rust files the program is made of. A kept list of three Rust folders is gone. The code is in
`scripts/lib/import-graph/test-reach.mjs`.

## What it saved

Nothing in time; it closes a gap. A change to a document now runs 6 to 7 more test files, and a
change to the Rust code behind the map runs 218, about 40 seconds on each of three machines.

## What we compared it with

Always running the tests that open files: 141 files and about 28 seconds more on every machine for
every change. Following each test while it runs: exact, but it needs a first run and a store.

## What it can miss, and when to go back

A path put together from data. We recorded every read of all 1,590 unit test files once and found one
such test; it now names its folder. The nightly run of everything is the net behind it.

## Where the idea came from

Our own review of how tests are chosen, after the same gap in the contract tests.

## Commits or pull requests

The commit `chore(ci): choose unit tests by the files they read`.
