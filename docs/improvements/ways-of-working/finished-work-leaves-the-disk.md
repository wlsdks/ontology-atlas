---
title: "Finished work leaves the disk without being remembered"
doc_type: improvement
status: current
area: process
date: 2026-12-24
result: "One command lists finished worktrees, branches and build folders in 8 s; a landing clears its own"
---

# Finished work leaves the disk without being remembered

## The problem

Each task gets its own worktree, and one holds 15 to 60 GB, nearly all of it Rust build output.
Clearing them was a step someone had to remember. On 2026-12-24 five finished worktrees and two idle
build folders were removed by hand and gave back 157 GB.

## What we did

`pnpm worktrees:clean` lists what is finished, with sizes and reasons, and names what it keeps and
why. `--apply` removes it. `pnpm pr:land` now clears the branch it landed and its worktree, and an
integration branch's slices with it. A line at session start says when something lies idle.

A worktree goes only when `origin/main` or another branch holds its last commit, it has no
uncommitted or untracked file, no lock, and no process in its folder. The pnpm of the landing itself does not
count (since 2026-12-24): before, a landing started in its own worktree always kept it.

## What it saved

Not measured yet: `--apply` has run only on test repositories. The first list on a Mac with 13
worktrees took 8 s and named 0.8 GB, because the finished worktrees had just been removed by hand.

## What we compared it with

`pnpm bundle:prune` and `pnpm integration:prune`, which need the branch names, and
`pnpm worktrees:prune-builds`, which keeps anything built in the last seven days. The new command uses
their rules for landed commits and for Cargo's locks.

## What it can miss, and when to go back

- A new worktree looks like a finished one, so one used in the last three hours stays.
- A terminal left open in a worktree keeps it, and so does a landing started from inside it.
- Files Git ignores go with their worktree.
- A squashed or cherry-picked copy does not count as landed, so that branch stays.

## Where the idea came from

The project owner asked for it after build output filled the disk.

## Commits or pull requests

The commits of branch `chore/clear-finished-work`.
