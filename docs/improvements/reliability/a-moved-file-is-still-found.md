---
title: "A file that moved is still found, and a shared part speaks for itself"
doc_type: improvement
status: current
area: analysis
date: 2026-12-24
result: "on memos, places with no file fell from 56 to 6; of 49 concepts that needed a look, 28 are marked instead of 11"
---

# A file that moved is still found, and a shared part speaks for itself

## The problem

The map says which file each concept lives in. When a commit moved that file, Atlas said the file was
gone and stopped watching it, so later changes to it marked nothing. A second fault worked the other
way: a change in one shared file marked every concept that uses it.

## What we did

When a named file is gone, Atlas asks Git which commit removed it and whether that commit gave it a new
name, and judges the concept by the file there (`src-tauri/crates/source-scan/src/moved_files.rs`). A
concept is judged by its own files; a shared part has its own row.

## What it saved

We mapped memos, an open source note app, as it was in July and replayed later work.

| 60 commits, 49 concepts whose behaviour changed | Marked | Marked wrongly |
|---|---:|---:|
| Before | 11 | 25 |
| Following moved files | 29 | 67 |
| And shared parts apart | 28 | 31 |

These rows come from a trial script of the two rules. The built version, on the whole map after 581
commits, says 6 concepts have no file, not 56. Its first read took 1.19 s instead of 0.58 s, and 0.02 s
after that.

## What we compared it with

Both rules apart and together, against AI judges who read each commit without seeing any rule's answer.
The pass marks were written first.

## What it can miss, and when to go back

Folders are not followed. A file mostly rewritten by the commit that moved it still counts as gone. A
change made only in a shared part marks that part, not its users: one of 29 in the sample.

## Where the idea came from

Reading what To review said about memos, where most rows claimed the folder was wrong.

## Commits or pull requests

The pull request from branch `fix/review-follows-moved-files`.
