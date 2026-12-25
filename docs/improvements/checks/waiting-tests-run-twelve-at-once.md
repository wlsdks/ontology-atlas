---
title: "Tests that wait run twice as many at once"
doc_type: improvement
status: current
area: process
date: 2026-12-25
result: "the app's 3,671 Rust tests take 107 s in place of 206, the other crates' 3,599 take 101 in place of 166"
---

# Tests that wait run twice as many at once

## The problem

The Rust tests of the app were the longest step of a local run, four minutes on average. Compiling took
50 to 90 s of that. The tests themselves took 206 s, with six at once, the share of the processor
[a heavy step gets](heavy-steps-share-the-cores.md). But they kept only three cores busy: most of them
wait for Git, for a clock or for a program they started. Half of the share stood empty.

## What we did

`shareOfMachine` in `scripts/lib/heavy-slots.mjs` gives nextest, which starts a process for each test,
twice the share. Compiling, Vitest and everything else keep the old number, and so does CI.

## What it saved

Measured on an 18-core Mac on 25 December 2026, one run each, other sessions working (load 12 to 37):

| Tests | Six at once | Twelve at once | Cores busy at twelve |
|---|---|---|---|
| the app, 3,671 | 206 s | 107 s | 6.1 |
| every other crate, 3,599 | 166 s | 101 s | 5.9 |

No test failed or needed a second try. At twelve the tests use the six cores the step was meant to have.

## What we compared it with

- The same on GitHub's Mac, which has three cores: six at once took 640 s in place of 713, and two tests
  with a time limit failed (run 51705413147). The added time of all tests rose from 2,126 s to 3,773: three
  cores were already busy. Taken back the same day.
- Starting the real Git in place of the one in `/usr/bin`, which looks for it first: 4.0 ms a start
  in place of 7.8, and 170 s in place of 206 with six at once, but 115 s with twelve. No gain on top.
- Running the quick checks of a local run in another order: over 73 failed runs the first failure would
  come after 362 minutes in all in place of 407. Too little.

## What it can miss, and when to go back

A test that measures time can fail when more run beside it. nextest names a test that passed on its
second try; when such names grow, give those tests a turn of their own (`one_at_a_time_tests`).

## Where the idea came from

The processor time of one run beside its time on the clock. No outside source.

## Commits or pull requests

`9cdf4712a4`.
