---
title: "A folder is read once, by Rust, and the page gets only what it shows"
doc_type: improvement
status: current
area: desktop
date: 2026-12-18
result: "20,000 files: first open from 1.64 s to 1.30 s, peak memory from 1,092 to 819 MB"
---

# A folder is read once, by Rust, and the page gets only what it shows

## The problem

Opening a folder did the same work twice. Rust read and parsed the files for the agents, and the
page read and parsed them again for the screens. The page therefore held every note's facts in
JavaScript, where each object costs more memory.

## What we did

The crate `src-tauri/crates/open-folder` reads the folder once and keeps it. It sends the page rows
in parts, and after a save one message with only the rows that differ. Each message names the state
of the folder it belongs to, so an old answer cannot reach a newer screen. The page reads no note by
itself.

## What it saved

20,000 files, three runs of each version in turn at load 5 to 19 (pull request 4666): first open
1.64 s, then 1.30 s; peak memory 1,092, then 819 MB; memory at rest 558, then 499 MB. Opening the
same folder again did not get faster: 0.95 and 0.98 s.

## What we compared it with

The release before it, with the page as reader. A faster reader in the page had been the answer
several times before; it left the folder read twice.

## What it can miss, and when to go back

The first version was slower on a second open, because it parsed every note again: 1.32 s against
0.88 s in the release before. Kept rows repaired that (see the file about reopening). A question
that screens ask often must now cross between two programs; ask it once for each state of the
folder.

## Where the idea came from

Our own measurements.

## Commits or pull requests

Commits `55a382a186`, `4ff805477d` and `6ca5c1e1fc`; pull request 4666;
`docs/specs/2026-11-29-app-logic-in-rust.md`.
