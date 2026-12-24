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
which Rust files the program is made of. Tests of our own scripts are found through every step of
the chain, not the first one. Two kept lists are gone: three Rust folders, and 82 pairs of script
and test. The code is in `scripts/lib/import-graph/test-reach.mjs`.

## What it saved

Nothing in time; it closes a gap. A change to a document now runs 6 to 7 more test files, and a
change to the Rust code behind the map runs 218, about 40 seconds on each of three machines. A change
to a script adds under a second for half of such merges and 43 seconds for the slowest tenth.

## What we compared it with

Always running the tests that open files: 141 files and about 28 seconds more on every machine for
every change. Following each test while it runs: exact, but it needs a store.

## What it can miss, and when to go back

A path put together from data. We recorded every read of all 1,590 unit test files once and found one
such test; it now names its folder. The nightly run of everything is the net behind it.

A test that names another file as its example. On 2026-12-23 a pull request passed its own CI and broke
two such tests on `main`. The cause is shown: that CI does not run the tests of scripts for a change in
the app's code alone. For about 84 minutes every branch that touched a script was refused before
its push, and two sessions each wrote a repair. The tests now look for an example themselves.

## Where the idea came from

Our own review, after the same gap in the contract tests.

## Commits or pull requests

The commit `chore(ci): choose unit tests by the files they read`. The broken example: pull requests
#5008 (cause), #5012 and #5013 (repairs); the 84 minutes lie between the merges of the first two.
