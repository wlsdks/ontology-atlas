---
title: "Git's reads for one answer run side by side"
doc_type: improvement
status: current
area: desktop
date: 2026-12-23
result: "a stopped merge of 3,000 files is read in 1.14 s, before 1.77 s"
---

# Git's reads for one answer run side by side

## The problem

Atlas shows no text of a file whose name says that it holds a secret, nor of a file that the same
change gave that text. Where such a file changed, five more reads by Git and one of the changed
files decide that. They ran one after another, and in a large merge the person waited for the sum.

## What we did

Each read that needs no other's answer starts at once, and Atlas waits for the slowest. What is
read, and what is withheld, did not change. A read that fails still withholds every file. The code
is in `src-tauri/src/git/document/withheld.rs`.

## What it saved

Time on the clock on 2026-12-23, on an 18-core Mac, in an optimised test program. The folder was a
copy of this repository with 13,536 files, stopped in a merge of 3,000 files with 50 conflicts.
Each figure is the middle one of seven runs.

| | Before | After |
|---|---|---|
| Stopped merge, as the merge left it | 1.77 s | 1.14 s |
| The same after a `git status` | 1.15 s | 0.81 s |
| List of changes, as the merge left it | 1.72 s | 1.10 s |
| The same after a `git status` | 1.05 s | 0.73 s |

## What we compared it with

Starting the later reads before it is known that they are needed would save more, and cost every
other repository their processor time. We did not measure it.

## What it can miss, and when to go back

The processor does the same work in less time, so up to three Git processes run at once here. If
the app is seen to slow other programs during a large merge, look here first.

## Where the idea came from

Our own trace of the times at which each Git process started and ended.

## Commits or pull requests

The commit that adds this file.
