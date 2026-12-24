---
title: "A folder taken off the list stays off"
doc_type: improvement
status: current
area: desktop
date: 2026-12-24
result: "not measured; a removed folder is no longer allowed again at the next start"
---

# A folder taken off the list stays off

## The problem

A person takes a folder off Atlas's list and expects that Atlas may no longer read it. The row went. The
permission stayed in its file, and the next start gave it back without asking. Often Atlas had
recorded the folder above the listed one, found no equal entry, and answered that all was done.

## What we did

The permission goes from the file first, before anything is deleted. If the file cannot be written, the
folder stays on the list and the person is told. Where one permission covered several folders, those
that stay get their own in the same save (`src-tauri/src/vault/grants/narrowing.rs`).

The copies kept to undo an agent's work go too, and the button says so before the second press. It also
names a map that stays but would lose its code.

## What it saved

Not measured. The removal was tried in a hidden build of the app, with restarts, a kill at four points
and a damaged file.

## What we compared it with

Deleting, at the next start, the undo copies of every folder that is not on the list. That was built. The
review showed that a lost list would then delete copies a person still needs. Now only what a removal
marked is deleted.

## What it can miss, and when to go back

Tests and the review had passed when the app was tried, and it showed two faults at once. The warning said
nothing when the map in question was the open one. And for a map that has its project's name it read
"shop5 stays on the list" while shop5 was being removed. Both are fixed, with tests; they were not tried
in the app again.

CI's Windows tests then found a third fault. There the list and the stores spell the same path in two
ways, so a removed folder's search index stayed on the disk, and so did the undo copies of a folder that
was already gone. One function now gives the spelling the stores use (`src-tauri/src/verbatim.rs`).

A removed folder can be read until the app quits. Some permissions still have no row to remove them by.

## Where the idea came from

Two older faults, found in the review of [the files of a newer Atlas](a-newer-file-is-left-alone.md).

## Commits or pull requests

Pull request #5056 (`99dc56eb30`, `afa29b5063`, `903cf31a73`, `d831ce5780`, `deb5dcc2ac`), not merged when
this was written. Slice S29, part 2.
