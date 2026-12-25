---
title: "Every wait on another program ends"
doc_type: improvement
status: current
area: desktop
date: 2026-12-23
result: "0 waits without a limit or a Stop in shipped app code, from 19; about 0.6 ms more for each Git read"
---

# Every wait on another program ends

## The problem

Atlas asks Git for most of what it says about a repository, and asks macOS's `open` to show a
folder. Fifteen places waited for Git and four for `open` with no limit. When the program never
answered, on a drive that had gone or while Finder hung, the screen that asked stayed busy until the
person quit the app. Installs had the same wait fixed before, one call at a time.

## What we did

One function runs every Git that stays on this computer (`src-tauri/crates/git-calls/src/runner.rs`). A limit is
part of its type, and the caller says whether the run reads (two minutes) or changes something
(twenty, since a large worktree is rightly slow). It holds even when the system holds the program's
start. A commit from the Git screen is the one run a person ends and no clock: its hooks and its
signing program may rightly need longer than any limit, so the screen shows the time and a Stop,
which gets its answer even when the system holds the start. `open` gets 15 seconds. Clippy refuses the calls that wait without a limit in shipped code
(`src-tauri/clippy.toml`).

An end needs an honest answer. Several callers took "no answer" for "no": a fix was called fixed
because its file could not be read. They now tell the two apart. The Git screen's one look at the
whole repository asks only the index, so a huge one does not run into the limit.

## What it saved

No shipped call is left, from 19. A `git rev-parse` through the new function took 7.9 ms at the
median against 7.3 ms (150 each, an M-series Mac, debug build). That one look took 15 ms
instead of 74 (13,594 files, 7 runs each).

## What we compared it with

A limit at each place: the fault stays in the next one. One limit for all: it ends a rightly long
worktree, or makes a person wait twenty minutes for a read.

## What it can miss, and when to go back

`Child::wait` is not refused, since most calls follow a kill. On Windows a change that is ended may
leave Git's lock file. If a person reports a read ended at two minutes that would have finished,
raise that limit, not the rule.

## Where the idea came from

Our own read of the code, and an independent review that hung Git at each caller.

## Commits or pull requests

`3a41f16060`, `85c353de25`, `f66db360a6` and `607064fc90`.
