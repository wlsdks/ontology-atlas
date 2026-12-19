---
title: "A cache for test code was tried and dropped after one day"
doc_type: improvement
status: historical
area: process
date: 2026-12-12
result: "about 4 % less waiting, against runs that broke each other"
---

# A cache for test code was tried and dropped after one day

## The problem

Vitest translates each source file before a test can load it. A focused check starts Vitest again
and again, and each start translated the same files.

## What we did

We switched on Vitest's experimental cache on disk, added one missing setting to its key, and kept
it under 400 MB by moving it aside when it grew past that. The next day two runs in one folder broke
each other: one found the cache too large and moved it away while the other was writing into it. The
second run failed because files had disappeared. We removed the cache.

## What it saved

172 s without it, 165 s with it, over the three projects together: about 4 %. Twenty mixed files
gained about a quarter. A full run left about 200 MB in every worktree.

## What we compared it with

Not limiting the size, which would have filled the disk, since each worktree had its own. Sharing
loaded code inside one run, which stayed.

## What it can miss, and when to go back

Nothing is in use any more. Try again when the cache limits its own size and two runs may use it at
once.

## Where the idea came from

Vitest's `experimental.fsModuleCache`.

## Commits or pull requests

Commits `3ae65fce7e`, `68dba12811` and, for the removal, `ac125930ad`. What it teaches: a small gain
is not worth a failure that depends on what else is running.
