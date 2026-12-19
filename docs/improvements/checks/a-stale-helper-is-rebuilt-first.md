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

## What it saved

The stuck run had two files left after 3 min 40 s; after a rebuild they pass in seconds
(2026-12-19).

## What we compared it with

A shorter limit for every test, refused: it fails good tests on a busy machine.

## What it can miss, and when to go back

A source edited while the tests are running. The next run rebuilds it.

## Where the idea came from

Our own contract tests, which did this for the MCP program.

## Commits or pull requests

Commit `8f16c18b97`.
