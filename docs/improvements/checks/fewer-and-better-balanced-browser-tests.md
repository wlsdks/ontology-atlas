---
title: "The browser tests before a merge were cut and spread evenly"
doc_type: improvement
status: current
area: process
date: 2026-09-27
result: "a full run went from 19.5 to about 10.5 minutes"
---

# The browser tests before a merge were cut and spread evenly

## The problem

A merge waited 17 to 20 minutes for browser tests and 5 for everything else. Some tests passed or
failed by luck.

## What we did

Three things together. Five machines in place of three, with the files spread by their measured
times. 280 tests removed: sizes of phones and tablets the app does not support, the same check at
two nearly equal widths, tests that restate a constant, tests contained in another. And waits that
depended on luck now wait until the screen is at rest. Tests that measure real time moved out of the
merge.

## What it saved

A full run went from 19.5 to about 10.5 minutes; the number of tests before a merge from 1,049 to
769 (2026-09-27).

## What we compared it with

More workers on each machine: four were only 10 % faster than two (219 s against 242 s), because
each test then ran 44 % slower.

## What it can miss, and when to go back

A removed test that would have caught something. A test may go only when another one fails for the
same fault. The times behind the spread grow old; `pnpm e2e:durations` takes them again.

## Where the idea came from

Our own measurement.

## Commits or pull requests

Pull requests 1961 and, for an earlier balance, 1805; commit `3a243ae6dd`.
