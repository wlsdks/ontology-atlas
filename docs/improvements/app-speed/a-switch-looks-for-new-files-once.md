---
title: "A switch looks for new files once"
doc_type: improvement
status: current
area: git
date: 2026-12-29
result: "a branch switch among 17,985 files: 672 ms before, 591 ms after"
---

# A switch looks for new files once

## The problem

After Git has switched a branch, Atlas names the files that Git could not write. For that it read
the same three lists as before the switch: new files, staged files and changed files. Finding new
files means reading every folder. A log of each Git call showed that this took 74 to 78 ms of a switch in
this repository.

## What we did

A new file is never one that Git failed to write, because Git does not know it. So only the changed
files are asked for afterwards. A merge had the same step and got the same change. The code is
`not_written` in `src-tauri/crates/branch-acts/src/switching.rs` and in `merging/landing.rs` beside
it. The look before the switch stays whole: it tells whether a refused switch left all as it was.

## What it saved

24 switches in each of three rounds, old and new in turn, on a busy 18-core Mac, 2026-12-29. The
middle of the three medians, and the slowest switch of all:

| | before | after |
|---|---|---|
| 17,985 files | 672 ms, slowest 805 | 591 ms, slowest 689 |
| 5,000 files | 269 ms, slowest 355 | 214 ms, slowest 312 |

A merge was not measured.

## What we compared it with

The old way, over folders put together by chance: both named the same files.

## What it can miss, and when to go back

Nothing that the older look told. Most of a switch is still about 23 short Git calls, one after the
other. A test counts the calls and fails when the second listing comes back.

## Where the idea came from

A study of where the Git screen waits. No outside source.

## Commits or pull requests

Commit `0e2bdc6786`; the figures are from its measurement.
