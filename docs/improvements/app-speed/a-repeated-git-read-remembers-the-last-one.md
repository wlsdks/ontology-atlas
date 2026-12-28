---
title: "A repeated Git read remembers the last one"
doc_type: improvement
status: current
area: git
date: 2026-12-25
result: "one read of a quiet worktree: 209 ms of processor time before, 39 ms after"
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
files asks as before. Since 2026-12-29 the changed lines of uncommitted files are read over it too
(`git-review/src/repository_changes/lines.rs`).

## What it saved

Processor time of one round of `git status`, 15,635 files, a busy Mac, medians of 12 to
15 reads in three alternated rounds, 2026-12-25. The first and the last row were measured again, with
15,858 files, after the review below:

| | 1 worktree | 5 worktrees |
|---|---|---|
| nothing changed | 209 to 39 ms | 1,074 to 185 ms |
| 1 file edited | 202 to 41 ms | 986 to 214 ms |
| 50 files edited | 211 to 39 ms | 920 to 301 ms |
| all files got new times, after the first read | 1,403 to 40 ms | 7,238 to 219 ms |
| a file staged before each read | 233 to 117 ms | 1,054 to 550 ms |

The lines of 15 files, 24 calls in each of three rounds, 2026-12-29, middle median: 148 to 113 ms
among 17,985 files, 76 to 64 ms among 5,000. The first call, which makes the index, took 267 before
and 359 ms after; in the app the list of files should have made it already.

## What we compared it with

Git's settings alone gave wrong answers: a touched file stayed clean after an attribute changed, and
a repository made inside a known folder stayed unseen. One thread alone saved a third.

A review found that our first version was wrong for up to ten minutes when a settings file that Git
includes came later, or had said nothing until then. We had watched only the files that already held a
setting. Now each file a setting names is watched, there or not. Named changes and 3,600 random steps
then gave the answers of plain Git.

## What it can miss, and when to go back

Which files are withheld as secret is asked anew at each call for lines. That depends on the text of
files nobody asked for, and no cheaper proof than the listing says that none was written.

The first read after the index moved takes longer: 118 ms, not 71. Outside a Mac's own disk, and with
submodules or a split or sparse index, Atlas asks as before. While Git may not read a `.gitignore`, nothing new is remembered. If a list ever
differs from `git status`, turn this off.

## Where the idea came from

Git's documentation of [the untracked cache](https://git-scm.com/docs/git-update-index) and
[its format](https://git-scm.com/docs/gitformat-index).

## Commits or pull requests

Commit `e8e8ca8bd2`, whose store the Work and Git screens use since the commit that adds this file.
