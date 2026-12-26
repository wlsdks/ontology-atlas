---
title: "The areas of the app stand in crates of their own"
doc_type: improvement
status: current
area: architecture
date: 2026-12-26
result: "one changed line in an area to its built tests: 10.4 s to 2.1 s; the app after a real change: no quicker; a build from nothing: 6 to 20 % more work"
---

# The areas of the app stand in crates of their own

## The problem

The app was one Rust crate of about 278,000 lines with its tests. The compiler builds a crate as a whole, so one changed
line built all of it again. The first three crates that left helped the rest of the app little.

## What we did

All 15 areas left, and the largest were cut again inside: 26 crates. `src-tauri/shrinking-lists.toml` names which
area may stand on which (`area_edges`), and that list only shrinks.

## What it saved

Before is `e02cdc8fae`, after `8533ebd88c`. 2026-12-26, Apple M5 Pro, 18 cores, 6 jobs, debug, three rounds, medians. The
machine was in use.

| | Before | After |
|---|---|---|
| one line in an area, its tests built | 10.4 s | 2.1 s |
| a real change, the app built | 7.8 s | 7.7 s |
| the same with the tests of what it touched, processor time | 34.5 s | 51.1 s |
| those tests run, 12 changes, one round | 151.6 s | 27.7 s |
| from nothing, the app, instructions | 3,902 thousand million | 4,142 (6 % more) |
| from nothing, then all tests, instructions | 4,710 thousand million | 5,632 (20 % more) |

**The aim of nine tenths less was not reached, and a build from nothing is dearer than the 5 % we allowed.** The shorter
test run is partly tests that no longer run: those of crates that depend on the touched one. A feature is
no cheaper for an agent. No command, operation or test was lost.

## What we compared it with

The marks fixed before most areas left ([migration.md](../../architecture/migration.md), "How S38 to S41 are judged").

## What it can miss, and when to go back

- 54 other merges lie between the two commits, so the share of the cut is unknown.
- Why a real change compiles more was not measured. We believe an edit low down compiles every crate above it.
- No further crate is cut for speed until a build from nothing is back within its mark.

## Where the idea came from

Our own plan: [layers.md](../../architecture/layers.md), 4.4.

## Commits or pull requests

#5284, #5320, #5321, #5343. Every figure, with its limits:
[the experiment](../../experiments/2026-12-26-what-cutting-the-app-crate-bought.md).
