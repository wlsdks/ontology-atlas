---
title: "Every wait on another program ends"
doc_type: improvement
status: current
area: desktop
date: 2026-12-23
result: "0 waits without a limit in shipped app code, from 18; about 0.6 ms more for each Git read"
---

# Every wait on another program ends

## The problem

Atlas asks Git for most of what it says about a repository, and asks macOS's `open` to show a
folder. Fourteen places waited for Git and four for `open` with no limit. When the program never
answered, on a drive that had gone or while Finder hung, the screen that asked stayed busy until the
person quit the app. Installs had the same wait fixed before, one call at a time.

## What we did

One function runs every Git that stays on this computer (`src-tauri/src/git/runner.rs`). It has no
default: the caller says whether the run reads or changes something. A read gets two minutes and a
change twenty, because making a worktree of a large repository is rightly slow. A read that passes
its limit says nothing was changed; a change says it may have been made. A `git` that does not tell
its version in time is no longer called missing.

The limit holds even when the system holds the program's start. One other function starts `open`,
for 15 seconds.

Clippy now refuses the three calls that wait without a limit in code the app ships
(`src-tauri/clippy.toml`).

## What it saved

No shipped call is left, from 18. A `git rev-parse` through the new function took 7.9 ms at the
median against 7.3 ms (150 each, an M-series Mac, debug build).

## What we compared it with

A limit at each place: the fault stays in the next one. One limit for all: it ends a rightly long
worktree, or makes a person wait twenty minutes for a read.

## What it can miss, and when to go back

`Child::wait` is not refused, since most calls follow a kill. On Windows a change that is ended may
leave Git's lock file. If a person reports a read ended at two minutes that would have finished,
raise that limit, not the rule.

## Where the idea came from

Our own read of the code. No outside source.

## Commits or pull requests

`3a41f16060`, `85c353de25` and `f66db360a6`.
