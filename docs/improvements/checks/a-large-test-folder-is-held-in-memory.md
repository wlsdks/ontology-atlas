---
title: "A test folder of 50,000 notes is held in memory"
doc_type: improvement
status: current
area: process
date: 2026-12-19
result: "13 tests went from 14.2 s or more to 8.3 s or less"
---

# A test folder of 50,000 notes is held in memory

## The problem

The tests that hurt a walk over the graph wrote 272,000 small files into each worktree's build
folder and read them in every run. On Windows they took 394 of 2,391 test-seconds, one of them 110
s, though the work under test took under 0.2 s.

## What we did

A test folder of 1,000 files or more is held in memory by `MemoryFolder` in the crate
`confined-files`. The app already reads its bundled example through the same type, so the folder
walk, the cache and the reading of a note's text are the same code. Smaller folders stay on disk.
One test asks every whole-graph question of the same 500 files both ways and expects equal answers
and equal read counts.

## What it saved

The 13 tests took 31.7 s when they wrote the files and 14.2 to 15.2 s with the files kept between
runs. In memory they take 7.2 to 8.3 s with the new test beside them, alternated on a busy Mac
(2026-12-19). Four planted faults fail them, as before.

## What we compared it with

A shortcut only tests can reach, which would skip the reading code. Smaller folders, which no longer
show a walk that grows with the graph. Keeping the files between runs, which a cache that emptied
the folder once broke.

## What it can miss, and when to go back

A file system that is slow or wrong with 50,000 files in one folder. The index's own tests still
write 10,000 and 20,000.

## Where the idea came from

SQLite's in-memory file layer is the same idea ([testing](https://sqlite.org/testing.html)).

## Commits or pull requests

`docs/specs/2026-12-19-fast-verification.md`, revision of 2026-12-19; commits `c6c53a4111` and, for
the type, `78a126070c`.
