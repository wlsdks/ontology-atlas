---
title: "A worktree is read when something in it changed"
doc_type: improvement
status: current
area: git
date: 2026-12-24
result: "96 Git programs in four quiet minutes on the Git screen before, 16 after"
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

Four quiet minutes in optimised builds, one waiting stand-in agent, 2,000 files, 2026-12-24, load 3 to
10, one run each. The right half was counted after a commit in Atlas and a return to the screen:

| | Before | After | Before, after a commit | After, after a commit |
|---|---|---|---|---|
| Monitor, `git status` | 22 | 4 | 21 | 4 |
| Git screen, Git programs | 96 | 16 | 144 | 24 |
| Monitor, the page's calls | 760 | 728 | 764 | 726 |
| Git screen, the page's calls | 350 | 449 | 350 | 451 |

These were made after the repairs named below, once the Mac's file notices worked again. A first count,
before both, gave nearly the same: 21 to 4 and 92 to 16.

One `git status` there takes 66 ms of CPU, 216 ms in this repository. The app's own CPU shows
no clear change: 0.54 and 0.59 % of a core on Monitor, 0.35 and 0.50 % on Git; after a commit 0.77 and
0.55 %, 0.50 and 0.39 %.

## What we compared it with

One shared question for all facts, in place of the page's timers. A reviewer refused it: if it stops,
every fact stops at once and looks quiet, and most of the CPU is in Git.

We had written down a number that would bring the question back: page calls above 0.3 % of a core. They
measure 0.37 %, as a bare call costs 1.2 ms. We decided against it all the same, since most of these calls
are cheap and keep the watcher alive. So the rule set beforehand was not followed.

## What it can miss, and when to go back

macOS can lose notices and say nothing: this Mac told 6 of 30 changes, and a second listener heard the
same 6. That was seen by using the screen; no test had shown it. The count was made on the day
[the Mac's service for them was broken](../checks/the-mac-s-file-notices-fell-behind.md). With the service
healthy, both heard 14 of 14. The first lost one shows up to a minute late; a read that finds it
brings ten seconds back for ten minutes (`watch-trust.ts`), and with them the old cost. If that is too
late, shorten `WATCHED_BEAT_MS`.

A review found that ordinary use undid most of the saving: a commit made in Atlas, or a file changed while
the screen was away, counted as a lost notice. It also found that reads stopped after the clock was set
back, and that a second save could wait for the minute. All three are repaired. Linux and Windows have no
watcher here and keep ten seconds.

## Where the idea came from

Our own count of what the app does in ten idle minutes, with `pnpm walk` and its step `idle:<seconds>`.

## Commits or pull requests

`dbec0652d2`, `1e8204015a`, `b43b13fb0b`; the repairs `e17ea5e1b1`, `ab17e0f18c`, `392a32e8f3`, `1f7f0312c6`,
`bc81492315`; the 0.3 %: `805082f465` and `2fa2cd13b6`. Not on `main` when this was written. Slice S06.
