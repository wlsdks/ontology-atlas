---
title: "Tests rebuild an outdated helper program before they start"
doc_type: improvement
status: current
area: process
date: 2026-12-19
result: "a run that looked hung for minutes passes in seconds"
---

# Tests rebuild an outdated helper program before they start

## The problem

A screen's test asks the app's own Rust code through a small helper program. When that program was
older than its sources it refused every question, the screen kept loading, and each test waited 15
to 30 s to fail. A run of such tests printed nothing for minutes and looked hung. Merging Rust work
into a checkout was enough to cause it.

## What we did

`scripts/packaging/site-data.global-setup.mjs` compares the helper with its sources before the first
test and rebuilds it when it is older, as was already done for the MCP program. Where the helper was
never built, the first refusal ends every later wait at once.

That made every run of one test file compile the helper after a Rust edit, though few files ask it. Now
the setup looks at the files chosen for the run. One whose imports never reach Node's `child_process`
cannot start a program, so nothing is built for it (`canStartProgram` in
`scripts/lib/import-graph/test-reach.mjs`). The contract tests ask the same before the MCP program.

## What it saved

The stuck run had two files left after 3 min 40 s; after a rebuild they pass in seconds
(2026-12-19).

In seven minutes of work on one Mac, building the helper for a single screen test took 224 s of
processor time, 9% of all the machine did. A screen test that starts no program now runs in 0.7 s after
a Rust edit. Of 1,783 screen test files 1,524 need no program, and of 271 contract tests 151
(2026-12-24).

## What we compared it with

A shorter limit for every test, refused: it fails good tests on a busy machine.

## What it can miss, and when to go back

A source edited while the tests are running. The next run rebuilds it. A test that starts a program
without `child_process` in anything it imports would meet an old one. To check the rule, both programs
were taken away and every test was run: 240 screen and 37 contract files failed, and the rule names all
of them.

## Where the idea came from

Our own contract tests, which did this for the MCP program.

## Commits or pull requests

Commit `8f16c18b97`.
