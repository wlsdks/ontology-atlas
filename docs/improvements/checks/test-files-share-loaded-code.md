---
title: "Test files that change nothing shared load the code once"
doc_type: improvement
status: current
area: process
date: 2026-12-11
result: "the contract tests went from 20.0 s to 13.5 s, with a third less processor time"
---

# Test files that change nothing shared load the code once

## The problem

Each test file started in a fresh process and loaded the same modules again. For tests that only
read files and compare them, this start was most of the cost.

## What we did

Contract tests, and later most unit tests without a screen, now share one loaded copy of the code
per worker thread. A file that replaces a module, fakes the clock or changes the environment could
disturb its neighbours, so 88 such files stay alone in a project of their own. A contract reads the
shared files for those patterns and fails when a new one appears unlisted.

Since 2026-12-24 there is no list. Three had grown to 116 files, and two branches that each added one met
in the same lines. The runner now finds the patterns in the file's own text. A file that has to run alone
for another reason says so in a line, `// @runs-alone: <why>`; one does.

## What it saved

All contract tests on an 18-core Mac, six workers (2026-12-11): 20.0 s and 128 s of processor time
before, 13.5 s and 82 s after. The verdicts of all 2,755 tests matched the old way in three shuffled
orders. For the unit tests the commit gives the same three-order proof and no time.

## What we compared it with

Keeping transformed files on disk between runs, tried beside it and dropped (see the file about that
cache).

## What it can miss, and when to go back

A test that leaves something behind for the next one. It shows as a failure that depends on the
order. Write that line, with the reason, at the top of the file.

## Where the idea came from

Spring's shared [test
context](https://docs.spring.io/spring-framework/reference/testing/testcontext-framework/ctx-management/caching.html),
named in the commit as the model.

## Commits or pull requests

Commits `6c9dce9662` and `a22e0c04bb`. Without lists: `4b45afd855`, slice S34, part 5, not on `main` when this
was written.
