---
title: "A test keeps no record of who made an element"
doc_type: improvement
status: current
area: process
date: 2026-12-25
result: "screen tests take a fifth less processor time: 90 s before and 72 s after, on 48 files"
---

# A test keeps no record of who made an element

## The problem

We recorded where the processor time of our slowest screen test goes. One function of React's
development build, `jsxDEV`, held 2.1 of about 20 s by itself, more than any function of ours. For every
element it makes, that build records the call stack, so that a warning can later say who made the
element. A screen test makes thousands of elements a second, and no test reads those records.

## What we did

React stops recording when it has made 10,000 records in a second. `vitest.setup.ts` holds that count at
its limit, so a test makes none. Everything else of the development build stays, with its warnings and
its checks of wrong use.

## What it saved

48 files, 684 tests (the Library page, the chat panel and the Git screen), one at a time, runs taken in
turn on an 18-core Mac with other work running (2026-12-25):

| | Processor time, two runs |
|---|---|
| Before | 90.0 and 89.9 s |
| After | 72.9 and 70.8 s |

The same tests passed. Not measured on GitHub yet.

## What it can miss, and when to go back

A React warning in a test's output no longer says which line made the element. Remove the block for
one run when that line is what you look for. The count is a private name of React, so an upgrade may
rename it; the setup file then stops every screen test and says so.

## Where the idea came from

A processor record of our own test (`node --cpu-prof`), and React's source, which names the limit.

## Commits or pull requests

The commit `perf(tests): keep no record of who made each element`.
