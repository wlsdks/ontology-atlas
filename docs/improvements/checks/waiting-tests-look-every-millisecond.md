---
title: "Tests that wait for a condition look every millisecond"
doc_type: improvement
status: current
area: process
date: 2026-12-11
result: "128 test files went from 95.9 s to about 69 s of test time"
---

# Tests that wait for a condition look every millisecond

## The problem

One test file was idle for 7.0 of its 7.6 seconds. It waited 158 times for something to become true.
The helper it used looks again when the page changes or after 50 ms. A store or a mock changes no
page, so every such wait slept the full 50 ms.

## What we did

`tests/helpers/wait-for.ts` wraps the same helper with a look every millisecond. 115 test files take
it from there. The condition and the limit after which a wait fails are the same.

## What it saved

The 128 touched files: 95.9 s of summed test time, then about 69 s, locally (2026-12-11). One file
went from 8.6 s to 1.8 s, another from 3.0 s to 1.7 s.

## What we compared it with

No comparison was recorded. A faked clock would also avoid the wait where the test owns the timer,
and needs a rewrite of each test.

## What it can miss, and when to go back

More looks cost a little processor time. The faster wait also showed a hidden mistake: one test read
a value a moment too early, and the 50 ms had covered it.

## Where the idea came from

[Testing Library](https://testing-library.com/docs/dom-testing-library/api-async/) has the interval
as an option.

## Commits or pull requests

Commit `5cd5244be3`.
