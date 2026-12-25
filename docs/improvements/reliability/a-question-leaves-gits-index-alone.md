---
title: "Reading a repository never blocks somebody else's `git add`"
doc_type: improvement
status: current
area: git
date: 2026-12-25
result: "failed `git add` runs beside Atlas's reads: 42 of 250 before, 0 of 250 after"
---

# Reading a repository never blocks somebody else's `git add`

## The problem

An agent's `git add` failed at times while Atlas read the same folder: `index.lock` existed. The
index is the file in which Git keeps what is staged and when it last saw each file. `git diff`
leaves out a file whose time moved but whose text did not, and then writes the index, under a lock,
to remember the new time. What keeps `git status` from doing that has no effect on `git diff`.

## What we did

A comparison with the files on disk reads a private copy of the index, removed when Git ends. The
crate that starts every Git run does this, so no caller has to think of it
(`src-tauri/crates/hardened-git/src/index_copy.rs`). Aborting a merge had needed that hidden write;
it now refreshes the index itself.

## What it saved

On a clone of this repository (15,583 files), with 400 files touched before each read, 42 of 250
adds failed before and 0 of 250 after; with one file touched, 4 and 0. One read took 36 ms before
and 33 ms after. One busy Mac, one run each.

## What we compared it with

Turning the setting off and dropping the rows without a difference: with every file touched it took
2.7 to 3.1 s of processor time against 1.4 to 1.8 s, and touched pictures still counted as changed.
A copy kept between reads takes 0.1 s after the first, but somebody has to remove it, and
`git status` would still take its 1.5 s.

## What it can miss, and when to go back

After a whole folder got new times (a restored backup), each full comparison takes about 1.5 s of
processor time until somebody runs Git there; before, only the first did. The reads that repeat keep
their copy since ([the next step](../app-speed/a-repeated-git-read-remembers-the-last-one.md)). Where
no copy can be made, a touched file is listed as changed.

## Where the idea came from

Git's documentation of [`diff.autoRefreshIndex`](https://git-scm.com/docs/git-config).

## Commits or pull requests

Commit `37bb3b8aac`.
