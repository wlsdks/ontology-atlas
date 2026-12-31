---
title: "A file nobody touched is cleared of secrets at once"
doc_type: improvement
status: current
area: git
date: 2026-12-31
result: "Showing the cited lines of a document whose code did not change: about 11 to 1.1 s on a busy Mac"
---

# A file nobody touched is cleared of secrets at once

## The problem

Before Review shows the lines a document cites, it makes sure that no text of a secret file was moved
into the cited file since the last check. It looks for the commits that changed the file and follows
where their text came from. When no commit had changed it, that search found no such file and said that
it could not tell. The app then took the long way: every secret file followed through every commit. So
the simplest case, code that nobody touched, was the slowest: 5 seconds, 11 while the Mac was busy.

## What we did

A file that no commit of the range changed took no text over in any of them. When Git names no such commit,
the app now asks one more question: does a file stand at the end of the range under exactly this name? If
so, it is clear. A folder, a missing name, a link and any name beyond plain ASCII are still not told this
way and go the long way (`src-tauri/crates/shown-changes/src/withheld/origin.rs`).

## What it saved

A copy of this repository, 2,347 commits after the check, on the owner's Mac with other work running. The
old and the new program ran in turn, twice each, and their answers for three documents were equal.

| | Before | After |
|---|---|---|
| Lines of a document whose code did not change | 12,494 and 10,137 ms | 1,137 and 1,126 ms |
| Processor time of three documents, read twice | 14.9 s | 6.2 s |

On a quieter Mac the first row was 5,238 ms before.

## What we compared it with

Keeping the answer of the long way in memory. It would hold only until the next commit, and the first
question would stay slow.

## What it can miss, and when to go back

It rests on Git naming every commit that changed the file, merges against their first parent included, as
the long way does. The two ways are held against each other in the tests of `origin.rs`; go back if a case
is found where they differ.

## Where the idea came from

A measurement in the app itself. The earlier one had read only documents whose lines had changed, and so
missed the slowest case.

## Commits or pull requests

The commit that adds this file.
