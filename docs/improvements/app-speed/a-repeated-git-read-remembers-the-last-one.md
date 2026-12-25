---
title: "A repeated Git read remembers the last one"
doc_type: improvement
status: current
area: git
date: 2026-12-25
result: "one read of a quiet worktree: 208 ms of processor time before, 37 ms after"
---

# A repeated Git read remembers the last one

## The problem

The Work and Git screens ask `git status` again and again, and each time Git looks at every file and
folder. It would note what it learned in the index, the file that keeps what is staged. Atlas does
not let it, so that nobody's `git add` fails. After a whole folder got new times, every read
therefore compared all files again.

## What we did

Those questions read a private index that Atlas keeps in its cache folder. Git notes there what it
learned, on one thread. The kept index is made anew when the repository's own moves, or a file that
decides the answer does (`src-tauri/crates/hardened-git/src/kept_index.rs`). A step that changes
files asks as before.

## What it saved

Processor time of one round of `git status`, 15,635 files, a busy Mac, medians of 12 to
15 reads in three alternated rounds, 2026-12-25:

| | 1 worktree | 5 worktrees |
|---|---|---|
| nothing changed | 208 to 37 ms | 1,002 to 255 ms |
| 1 file edited | 202 to 41 ms | 986 to 214 ms |
| 50 files edited | 211 to 39 ms | 920 to 301 ms |
| all files got new times, after the first read | 1,403 to 40 ms | 7,238 to 219 ms |
| a file staged before each read | 209 to 133 ms | 1,005 to 802 ms |

## What we compared it with

Git's settings alone gave wrong answers: a touched file stayed clean after an attribute changed, and
a repository made inside a known folder stayed unseen. One thread alone saved a third.

## What it can miss, and when to go back

The first read after the index moved takes longer: 136 ms, not 68. Outside a Mac's own disk, and with
submodules or a split or sparse index, Atlas asks as before. If a list ever differs from
`git status`, turn this off.

## Where the idea came from

Git's documentation of [the untracked cache](https://git-scm.com/docs/git-update-index) and
[its format](https://git-scm.com/docs/gitformat-index).

## Commits or pull requests

Commit `e8e8ca8bd2`, whose store the Work and Git screens use since the commit that adds this file.
