---
title: "A small feature leaves whole, with its Rust side"
doc_type: improvement
status: current
area: architecture
date: 2026-12-24
result: "taking the notices out as a trial deleted 30 files and edited 7; before, 19 files had to be edited"
---

# A small feature leaves whole, with its Rust side

## The problem

[A small feature](a-small-feature-is-one-folder-and-one-line.md) had one folder on the page, but its Rust
side was spread. The background notices were named in eight shared files. To take them out, one had
to search.

## What we did

The Rust side is one folder too, with one line in `src-tauri/src/features.rs`. No code outside may name
the feature, and a test holds that. A command writes the first files.

A notice was neither a question nor a change of a file, so it had no kind. It is now a "cue": a small
effect on the person's own screen that keeps nothing. [One page](../../architecture/small-features.md)
says how to add a feature and take it out.

## What it saved

A feature with one switch and one operation is ten new files, five of them begun by commands, and one
line in each of two shared lists. We counted that from the steps of the page.

The notices were taken out by hand in a copy of the repository: 30 files deleted, 7 edited. Three checks
named what was left, such as a library only the notices used. The way back, after another feature had
joined, had no conflict.

## What we compared it with

Treating notices as changes, which would have waited for a later slice, or as questions, which would have
been false.

## What it can miss, and when to go back

The review found that a cue could delete a file: only its own file was checked, not what it calls. The
whole folder is checked now. What a started program does, no check sees.

Then somebody followed the page as a newcomer and had to guess. The type check of the tests did not know
a new feature's operations, and several steps were missing.

At first a feature could not change anything this way. It can since 2026-12-24: a command writes the first draft
of [a change](a-change-is-written-down-before-it-is-made.md), with a test that fails until the author fills it
in. One such feature was made and taken out: 11 new files and one line in each of two lists, and nothing
stayed behind.

A feature that fails while it is loading still
stops the app. Only the notices have moved.

## Where the idea came from

Our own design, after the trial of 2026-12-24.

## Commits or pull requests

In pull request #5112, not merged yet when this was written: `1411f0e161`, `2c4608f1c2`, `5ae9722434`, `072936e35d`, `619217a757`, `c5136d1900`. The change: `d84a6c84aa`. The trials:
`docs/architecture/migration.md`, "Revisions"; the two counts of the notices were not kept in a
commit. Slices S35, part 5, and S10, part D.
