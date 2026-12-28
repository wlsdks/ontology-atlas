---
title: "A switch asks Git its questions side by side"
doc_type: improvement
status: current
area: git
date: 2026-12-29
result: "a branch switch among 17,985 files: 531 ms before, 346 ms after"
---

# A switch asks Git its questions side by side

## The problem

Around one `git switch` Atlas asked Git some 25 things, one after the other. Timing each run inside
the process showed where the wait was: four comparisons with the disk (50 ms each), two of the index
(26 ms), one listing of new files (60 ms) and the switch itself (72 ms). The rest took 3 to 6 ms each.

## What we did

- What Git could not write is read from the changed files alone. New files are listed once.
- Files in conflict are read from the index, not by comparing the disk.
- Two reads run at once where neither needs the other (`git-calls/src/side_by_side.rs`, used in
  `branch-acts/src/switching.rs`).

Some reads stay in order, because together they guard uncommitted text. New files come before staged
ones, or one staged in between is in neither. Git's marks come after the disk: a mark hides an edit.

## What it saved

24 switches in each of three rounds, old and new in turn, on a busy 18-core Mac, 2026-12-29. Middle
median, and the slowest of all:

| | before | after |
|---|---|---|
| 17,985 files | 531 ms, slowest 549 | 346 ms, slowest 360 |
| 5,000 files | 194 ms, slowest 208 | 133 ms, slowest 155 |

An earlier step the same day, the first point above, took 672 to 591 ms under more load. Merge and
stash share some reads; not measured.

## What we compared it with

The old way, over 900 folders put together by chance, with staged, hidden, ignored and conflicting
files: the same answers, files, index and stashes.

## What it can miss, and when to go back

It starts the same programs in less time, so more run at once. If a switch ever writes over an edit,
look first at which reads were put side by side.

## Where the idea came from

A study of where the Git screen waits. No outside source.

## Commits or pull requests

Commit `0e2bdc6786` and the one that changes this file.
