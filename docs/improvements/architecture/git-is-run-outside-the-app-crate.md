---
title: "Git is run, and connected code is read, outside the app crate"
doc_type: improvement
status: current
area: architecture
date: 2026-12-26
result: "an edit in the rest of the app: 4.4 % less work to build the app, 6.9 % less for its tests, together with granted-vault"
---

# Git is run, and connected code is read, outside the app crate

## The problem

After [the first crate left](what-asks-a-model-stands-outside-the-app-crate.md), the next had to leave one after
another. Hosting agents needed all of the Git module to find a repository, because a three-line check pulled in
47 files.

## What we did

`src-tauri/crates/git-calls` runs Git (2,510 shipped lines); `connected-code` reads the connected code folder
(1,084). What tied the modules together moved down first.

**What went wrong:** a change in `git-calls` ran only its own tests, not those left in the app. Linux CI checked
the new crates without testing them.

## What it saved

One changed line in `git/recheck.rs`, which stays in the app. Before is `main`; after also holds `granted-vault`
(#5320). 2026-12-26, Apple M5 Pro, 18 cores, 4 jobs, debug, three rounds in swapped order after a warm-up.

| Compiler instructions, thousand million | Before | After | Median |
|---|---|---|---|
| build the app | 66.8, 64.2, 64.1 | 62.2, 61.4, 61.2 | 4.4 % less |
| build its tests | 103.5, 101.7, 101.4 | 95.9, 94.7, 94.6 | 6.9 % less |

**The gain is small.** 11 % of the app crate's lines left, so the saving does not follow the lines as the
first record believed. The owner asks for nine tenths less; the crates alone do not give that. The machine was busy (load 14 to 25), so we claim no seconds.

## What we compared it with

Two hidden apps with a stand-in agent got the same folder and presses: `main` with #5319, and this without it.
Their 1,393 lines of screen text differed only in live memory and program counts. **Our first comparison also said "same", but never connected the
code folder, so it had not looked at the moved code.** Six starts each: medians 576 and 565 ms, ranges overlap.
Size: 1.0 % more.

## What it can miss, and when to go back

- Not measured: an edit inside these crates, a build from nothing, the linker, each crate's own share.
- Windows: 3 of 5,379 tests failed, none in moved code. The record of #5320 tells them apart.

To go back, revert this before `granted-vault`.

## Where the idea came from

Our own plan: [layers.md](../../architecture/layers.md), 4.4.

## Commits or pull requests

#5321: `2346532c29`, `e87725afbf`, `a986415f3d`, `920af33c93`, `56280d7e07`. Measured: `c06be11dac`
against `1c23773f5a`; by hand, `5be72f4106`. Windows: CI run 51801380508. Figures come from the run's notes,
outside the repository.
