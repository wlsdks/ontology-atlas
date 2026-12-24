---
title: "A past week's workarounds are counted once"
doc_type: improvement
status: current
area: desktop
date: 2026-12-25
result: "opening the app on this repository costs the app 1.6 s of processor time instead of 17.9"
---

# A past week's workarounds are counted once

## The problem

At every start with a folder open, the app counted the workarounds of the last twelve weeks from
nothing. On this repository that is 14,551 versions of source files, 110 MB, on eight threads. Shown by
starting the app twice and reading its processor time: 17.9 s each time, for a map of 93 concepts. What
it had counted was kept only in memory.

## What we did

- A file's text is searched for the names a workaround needs (`setTimeout`, `catch` with nothing after
  it, `eslint-disable`) before it is parsed. Only 1,044 of the 14,551 versions hold one
  (`src-tauri/crates/workaround-count/src/classify/spelled.rs`).
- A syntax tree is walked with one cursor instead of one for each node.
- The counts of each past commit, which never change, are kept in the app's cache folder, one file for
  each folder on the list: paths and numbers, no text
  (`src-tauri/src/workarounds/count/kept_weeks.rs`). A week Git could not read whole is not kept, and
  the file goes when the folder leaves the list.
- Text is held 8 MB at a time instead of all of it.

## What it saved

On an 18-core Mac in use, the hidden test app on a clone of this repository (2026-12-25):

| | Before | After |
|---|---|---|
| Counting the 14,551 versions, one thread | 15.3 s | 2.9 to 4.1 s |
| App process, first start | 17.9 s | 5.1 s |
| App process, later starts | 17.9 s | 1.6 s |
| App process, memory after a later start | 182 MB | 71 MB |

All 14,551 answers are the same, byte for byte.

## What we compared it with

Keeping every version's findings on the disk: fourteen thousand entries instead of twelve, and Git
would still be asked for each week's list of files.

## What it can miss, and when to go back

A shape added to the count under a new name needs that name in the search; without it the shape's own
test fails. The first start of every new build counts the weeks again.

## Where the idea came from

A profile of the app's first seconds, looked at because the map was already drawn.

## Commits or pull requests

The commits that add this file.
