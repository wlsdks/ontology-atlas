---
title: "Git is asked only about the worktrees whose commit moved"
doc_type: improvement
status: current
area: desktop
date: 2026-12-22
result: "46 worktrees under busy agents: from about 23 Git processes a second to about 1, app from 16 % of a core to 4 %"
---

# Git is asked only about the worktrees whose commit moved

## The problem

Monitor lists every worktree with its commits ahead of the base and its last commit. Any commit in
any worktree made it read the list again, with two Git processes for each worktree. In a repository
with 46 worktrees and five busy agent sessions, that was more than 20 Git processes a second for as
long as the page was open, and starting them kept the app itself busy.

## What we did

A commit never changes, so what Git said about it stays true. Atlas keeps the answers of the last
read in memory and asks again only when a worktree's commit moved, or for all of them when the base
branch moved. The memory holds one listing and is never written.
`src-tauri/src/work_status/worktrees/known_heads.rs` holds it.

## What it saved

Measured on 2026-12-22 on an 18-core Mac, in a release build kept out of sight, on the same
repository, one run before and two windows of one run after.

| | Before | After |
|---|---|---|
| Git processes | 1,077 in 46 s | 41 in 43 s, 38 in 46 s |
| Time those processes took, added up | 12.5 s | 0.7 s, 0.8 s |
| App process CPU | 7.8 s in 50 s | 1.9 s in 50 s, 2.1 s in 55 s |

The agents committed less in the later windows, and the Mac was less busy, so part of the
difference is theirs: the list was read 10 times before and once in the second window after. That
one read started no process per worktree; each of the ten had started about 90.

## What we compared it with

Reading the list less often would leave a finished commit unseen for longer. One Git command for
all branches gives the last commits but not the count beyond the base for a detached worktree. We
measured neither.

## What it can miss, and when to go back

A replaced or grafted commit changes what Git says of the same commit; the page would show the old
count until the head or the base moves, or the app restarts. If a count is ever seen wrong after a
history rewrite, look here first.

## Where the idea came from

Our own trace of the Git commands the running app started.

## Commits or pull requests

`f0cf00a6c0`
