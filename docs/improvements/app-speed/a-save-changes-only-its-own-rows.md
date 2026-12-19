---
title: "A save updates only the files it touched"
doc_type: improvement
status: superseded
area: desktop
date: 2026-11-19
result: "50,000 files: from 350 to 470 ms of processor time a save to 5 to 7 ms"
superseded_by: docs/improvements/app-speed/a-folder-is-read-once-in-rust.md
---

# A save updates only the files it touched

## The problem

The part that watches the folder knew which files had changed and threw that away. It only said that
something had changed. Every save then made the app walk the whole folder and work everything out
again.

## What we did

The message names the changed files. The app replaced only those files' rows, counts and links, and
ordered only those again. When the system reports that it lost messages, the whole folder is read as
before.

## What it saved

At 50,000 files, 350 to 470 ms of processor time a save before and 5 to 7 ms after (2026-11-19, in
Node). The folder walk that the message saves was 675 ms.

## What we compared it with

A full rebuild, the state before. No other way was recorded.

## What it can miss, and when to go back

A forgotten dependency: one part is not updated and shows an old value. Tests compared the result
with a full rebuild after every kind of change. The idea stayed when the code moved to Rust in
December 2026; these TypeScript files are gone.

## Where the idea came from

Our own profile.

## Commits or pull requests

Commits `483ca09266`, `46f9a94a1b`, `c94e104da5` and `4d3677b2ac`.
