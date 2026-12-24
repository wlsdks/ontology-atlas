---
title: "A small feature of the page is one folder and one line"
doc_type: improvement
status: current
area: architecture
date: 2026-12-24
result: "a setting in four languages is 6 files and 27 lines, one of them shared; taking a feature out had edited 19 files"
---

# A small feature of the page is one folder and one line

## The problem

Atlas is to gain many small features and to drop some again. Taking out one of them, the background
notices, deleted 18 files, edited 19 others, and left five stored choices on the disk for good. Two
branches that each added a feature met in the same shared files.

## What we did

A feature says in its own folder what the app must know of it: what to show, its settings, its words in
each language. One line in `src/features/listed/list.ts` names it. The app and Settings read that list. A
plain switch needs no code of its own for drawing, finding or resetting it.

## What it saved

The smallest feature, one switch in four languages, is 6 files and 27 lines, counted in the trial below.
One of those lines is in a shared file. Two branches that each added one were joined in a copy of the
repository: no conflict, where they had met in two shared lists before.

To take one out, delete the folder and its line. For the notices three lines elsewhere remain, and a
check names two of them.

## What we compared it with

One list for each place, such as settings or words. The notices stood in five shared files, and two of
those conflicted when a removal was undone.

## What it can miss, and when to go back

The first version had a grave fault: one feature that threw an error took the whole app down at every
start. Each now fails alone. What its declaration throws while loading is still not
caught.

The plan wanted stored choices gone at the next start. They now stay 30 days, since features come back.
An older version does not know the moved choices and shows the defaults.

[The Rust side](a-small-feature-leaves-with-its-rust-side.md) followed. Only this one feature has moved.

## Where the idea came from

Our own design, after the trial of 2026-12-24.

## Commits or pull requests

`903bef0dce`, `9e8faddfbd`, `c4d9327ba6`, `0a25dfe831`, `6df8bd1706`, `b64492a0f0`, `44224ed89c`, on a
branch and not on `main` when this was written. Figures: `docs/architecture/migration.md`, S35 and
"Revisions". Slice S35, parts 1 to 4.
