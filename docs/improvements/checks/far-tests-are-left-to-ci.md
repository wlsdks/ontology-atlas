---
title: "A computer checks what is near a change, and CI checks the rest"
doc_type: improvement
status: current
area: process
date: 2026-12-24
result: "one real change of 76 files: unit tests 305 s, then 37 s; Rust tests 506 s, then 188 s, after the same compile"
---

# A computer checks what is near a change, and CI checks the rest

## The problem

About ten agents share one Mac. From 2026-12-20 to 24, 250 local runs took 43 hours. Every unit test
an import chain reaches took 13.8 of them and every Rust crate 11.3, and CI then ran both again. Most
tests that failed there had nothing to do with the change; the full machine had slowed them.

## What we did

A local run takes the changed tests and the tests nearest to each changed file: those that import it,
or else those of its first importers that have any. Each keeps its own pass, reused only while
everything the test reads is the same. Of the Rust tests it takes the changed crates and app modules,
and the direct users of a changed file with macOS code, since a pull request may start no Mac; since
25 December of a using module [only the part that uses it](a-user-of-a-change-tests-its-own-part.md). The
last line says what CI runs instead; `--wide` runs it here. The code is in
`scripts/lib/ci/local-run.mjs`.

## What it saved

Merge 3012585f8b, run both ways the same hour with everything compiled:

| | Before | After |
|---|---|---|
| Unit tests | 1,703 files, 305 s, load 32 to 67 | 121 files, 37 s, load 29 to 43 |
| Rust tests | 5,792, 506 s, load 32 to 67 | 2,529, 188 s, load 21 to 43 |

A second run used 207 kept passes and took 67 s. Worked out over 258 past steps, unit test time falls
from 35.7 to 5.7 hours.

## What we compared it with

Direct importers only: 4.8 hours, but 1,166 of 3,203 source files have no such test. No app tests in
Rust at all, refused because of macOS.

## What it can miss, and when to go back

CI finds these one round later: a changed text that a distant test quotes, and an app module's rule
that only another module's tests check. We planted one of each, and the local run missed both. The
second happened on 2026-12-24: a changed sentence of the MCP tool list, which the app compiles in from
another crate, left four app tests failing on main (#5154). Such a data file now also brings the app
modules that read it and their users. Go back if, over 14 days,
first CI runs that fail on a unit or Rust test rise by more than 3 points, or more than two a week fail
on a test the old run would have caught.

## Where the idea came from

Our own logs; no outside source.

## Commits or pull requests

Branch `perf/local-checks-leave-ci-its-work`.
