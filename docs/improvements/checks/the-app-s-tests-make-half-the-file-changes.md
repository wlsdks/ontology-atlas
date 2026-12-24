---
title: "The app's tests make about half as many file changes"
doc_type: improvement
status: current
area: process
date: 2026-12-24
result: "by group 4,163 to 2,151 thousand file changes (-48 %); the target of 700 thousand a run was not reached"
---

# The app's tests make about half as many file changes

## The problem

macOS tells other programs of each changed file, and [that service had fallen behind](the-mac-s-file-notices-fell-behind.md).
One run of the app's 3,423 tests made 3,348 thousand changes. Most came from Git: many tests made the same
small repository anew.

## What we did

A test program now builds each starting repository once. Every test gets a clone of it by one call of the
system (`src-tauri/crates/test-git-settings/src/ready.rs`). Making a repository with `git init` costs 348
changes and 13 ms. Cloning a ready one with two commits costs 8 and 0.5 ms.

Three tests of very many files write fewer. Git's sample files stay out.

## What it saved

**The target was 700 thousand a run, and we did not reach it.** Changes in thousands on one busy Mac, the
least of three runs or more for each group, before and after in turn:

| Tests | Before | After |
|---|---|---|
| All groups added up | 4,163 | 2,151 |
| The Git groups | 2,554 | 1,041 |

A whole run after is about 1.7 million: an estimate, not a count.

Time hardly moved: 170 and 186 s before, 155, 155 and 164 s after. Runs not taken in turn overlap: 134 s
before, 136 to 168 s after.

Each run left one folder behind, and now leaves none.

## What we compared it with

Copying file by file, or `git clone`: 725 changes and 25 ms.

## What it can miss, and when to go back

**The same meaning.** A stale, half-built or wrong copy makes a test fail; we planted each. Two of the three
reshaped tests failed on planted faults of the app. The third got none.

In two runs two tests passed only at the second try, and nobody kept their names.

The counter covers the whole Mac, so other programs are in every figure. Linux and Windows were not tried.

What is left, in thousands: many small groups 455, of which one test of a crowded folder is about 195;
stopped merges 201; remotes 188; work status 185. That one test must pass a limit of 20,000 files.

## Where the idea came from

Our own count of what each command changes.

## Commits or pull requests

`8d46a258ce`, `50581e21b2`, `733517204a`, `0527ca4d1b`, not on `main` when this was written. The figures were
read by hand that day, and their logs are not in the repository.
