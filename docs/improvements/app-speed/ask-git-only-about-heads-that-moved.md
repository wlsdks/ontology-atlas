---
title: "Git is asked about worktrees only when its records moved"
doc_type: improvement
status: current
area: desktop
date: 2026-12-22
result: "46 worktrees under busy agents: from about 23 Git processes a second to between 0.2 and 2.4"
---

# Git is asked about worktrees only when its records moved

## The problem

Monitor lists every worktree with its commits ahead of the base and its last commit. Any commit in
any worktree made it read the list again, with two Git processes for each worktree. An agent program
that started or ended did the same with about nine, though no commit had moved. With 46 worktrees
and five busy agent sessions that was more than 20 Git processes a second.

## What we did

- A commit never changes, so what Git said of it is kept in memory and asked again only when a
  worktree's commit or the base branch moved (`worktrees/known_heads.rs`).
- The whole list is kept until Git's records, a worktree's `.git` file or the repository's settings
  change, or a minute passes (`worktrees/kept_listing.rs`). Both files are under
  `src-tauri/src/work_status/`.

## What it saved

Measured on 2026-12-22 on an 18-core Mac, in a release build kept out of sight, on the same busy
repository. One run each; every window is 40 s unless it says otherwise.

| | Before | Commits kept | List kept too |
|---|---|---|---|
| Git processes a second, Sessions | 23 (46 s) | 3.0 | 1.0 |
| Timeline, Resources, Worktrees | not measured | 3.3, 2.5, 0.7 | 0.2, 1.2, 2.4 |
| App process CPU, Sessions | 16 % of a core (50 s) | 9.1 % | 3.8 % |
| Timeline, Resources, Worktrees | not measured | 6.4, 3.3, 2.1 % | 2.0, 2.0, 3.3 % |

The Library page, which starts no Git, used 3.9 % and 4.3 % in the last two runs. The agents and
the Mac were less busy in the later runs, so part of the difference is theirs.

## What we compared it with

Reading the list less often would leave a finished commit unseen for longer. We did not measure it.

## What it can miss, and when to go back

A branch moved from outside its worktree, or a change in the person's own Git settings, shows after
up to a minute. A replaced or grafted commit keeps its old count until its head or the base moves,
or the app restarts. If a count is ever seen wrong after a history rewrite, look here first.

## Where the idea came from

Our own trace of the Git commands the running app started.

## Commits or pull requests

`f0cf00a6c0`, `e55f2c171e`
