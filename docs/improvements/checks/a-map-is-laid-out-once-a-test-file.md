---
title: "A test file asks for the same map layout once"
doc_type: improvement
status: current
area: process
date: 2026-12-25
result: "2,326 program starts, then 1,506, in the map tests of one sweep"
---

# A test file asks for the same map layout once

## The problem

The map tests ask the app's own Rust code for every layout, and each question starts a process. In one
sweep they asked 2,326 times, and 820 of those questions had already been answered in the same test
file, byte for byte. A start costs a few milliseconds on a Mac. On GitHub's machines it costs about 44
more, worked out from how much slower the files with many starts are there. Why, we do not know.

## What we did

The helpers that ask for a layout keep each answer for the rest of the test file and hand every caller
its own copy (`tests/helpers/remembered-layout.ts`).

## What it saved

**Measured**: starts in one sweep, 2,326, then 1,506. **Calculated**: about 36 of the 1,605 seconds
all test files take together on GitHub. All 2,554 tests of the 168 files concerned pass as before.

## What we compared it with

One program kept running that answers every question would save all the starts. It needs a way to wait
for an answer inside a blocked test, which has made tests hang on macOS before.

## What it can miss, and when to go back

If the program ever gave two answers to one question, a test file would no longer see it. The Rust
tests of the layout check that. Go back if a layout starts to depend on anything but its request.

## Where the idea came from

Our own logs; no outside source.

## Commits or pull requests

Branch `perf/slowest-tests`.
