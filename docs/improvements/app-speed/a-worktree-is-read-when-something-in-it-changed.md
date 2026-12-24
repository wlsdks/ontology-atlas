---
title: "A worktree is read when something in it changed"
doc_type: improvement
status: current
area: git
date: 2026-12-24
result: "four quiet minutes on Git: 92 Git programs before, 16 after"
---

# A worktree is read when something in it changed

## The problem

Monitor read every worktree with an agent each ten seconds, and the Git screen the open folder, though
nothing had changed. After a push from a terminal Monitor still asked "Push 3 commits", because no
file it compared had moved.

## What we did

One rule, `readDue`, serves both screens: read when macOS tells of a file change or a stamp moved, else
once a minute. The stamp now covers the refs a push and a moved base write. Where nobody watches, or
the watcher reported an error or missed a change, ten seconds stay. Git names the base once for all worktrees. The page's
loops for such facts have one home, `useLiveFact`; two moved.

## What it saved

Four quiet minutes in optimised builds, one waiting stand-in agent, 2,000 files, 2026-12-24, load 9
to 18:

| | Before | After |
|---|---|---|
| Monitor, `git status` | 21 | 4 |
| Git screen, Git programs | 92 | 16 |
| Monitor, the page's calls | 765 | 728 |
| Git screen, the page's calls | 349 | 450 |

One `git status` there takes 66 ms of CPU, 216 ms in this repository. The app's own CPU did not fall:
0.75 and 0.73 % of a core on Monitor, 0.49 and 0.57 % on Git.

## What we compared it with

One shared question for all facts, in place of the page's timers. A reviewer refused it: if it stops,
every fact stops at once and looks quiet, and most of the CPU is in Git. A bare call
costs 1.2 ms, so Monitor's are 0.37 % of a core.

## What it can miss, and when to go back

macOS loses notices under load and says nothing: this Mac told 6 of 30 changes. The first lost one
shows up to a minute late; a read that finds it brings ten seconds back for ten minutes
(`watch-trust.ts`), and with them the old cost. If that is too late, shorten `WATCHED_BEAT_MS`.

## Where the idea came from

Our own count of what the app does in ten idle minutes, with `pnpm walk` and its step `idle:<seconds>`.

## Commits or pull requests

`dbec0652d2`, `1e8204015a`, `b43b13fb0b`
