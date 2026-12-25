---
title: "Code that only uses a change tests its own part"
doc_type: improvement
status: current
area: process
date: 2026-12-25
result: "the app's Rust tests of one real change: 127 and 107 s, then 33 and 17 s; over 56 merges 31 % less test time, calculated"
---

# Code that only uses a change tests its own part

## The problem

The app's Rust tests are the largest part of the local checks: 178 of 791 minutes in 113 runs over 13
hours. Half of their time is the module `git`, whose tests start the real Git, one of them 1,773 times.
A local run takes the changed modules and those that use a changed file with macOS code directly. It
took a using module whole. So one file of `git` that names `vault` started all tests of `git`, and
43 of 56 runs held them.

## What we did

A changed module is still tested whole. Of a module that only uses it, the run takes the part whose
file names it: `git::document`, not `git`. The rule is in `scripts/lib/ci/local-run.mjs`. A kept pass
reads the longer names too, and a file such as `layout_tests.rs` is asked for under both names it can
have.

## What it saved

One real change of 25 December, "go on with a started task", both choices run in turn on one Mac:

| | Tests | First | Second |
|---|---|---|---|
| Before | 2,126 | 127 s, load 27 | 107 s, load 32 |
| After | 520 | 33 s, load 32 | 17 s, load 38 |

Of the last 150 merges 56 start tests of the app, and 41 of those start fewer. The time of the chosen
tests falls from 55,541 to 38,491 s, or 31 %, calculated from the median time of each test in the kept
outputs, added up as if they ran one after another.

## What we compared it with

- Narrowing the changed module as well. Counted over changes of the app's own files alone, which start
  fewer modules, that gives 31 % where this choice gives 17 %. Refused: the parts of one module lean on
  each other, and only 5 recorded failures could show what it would miss.
- Making the Git tests start Git less: 0 to 21 % of the starts in eight slow tests repeat an earlier
  one with nothing written between. The rest is the work they check.

## What it can miss, and when to go back

A fault that shows only in another part of a using module, for example in the tests of the whole Git
screen. `main` runs every test up to four hours after the merge. The four tests that failed on `main`
after #5154, which this choice was once widened for, are still chosen. Go back if by 8 January 2027 two
failures of the app's Rust tests on `main` would have been caught by the wider choice.

## Where the idea came from

Our own logs; no outside source.

## Commits or pull requests

Branch `perf/git-tests-start-git-less`.
