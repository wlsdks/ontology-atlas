---
title: "A Rust crate reruns only for the files it reads"
doc_type: improvement
status: current
area: process
date: 2026-12-22
result: "after a local commit of page code alone, 619 summed test seconds no longer rerun in 643 of 679 commits"
---

# A Rust crate reruns only for the files it reads

## The problem

A local check keeps each crate's pass until one of its inputs changes. Ten crates counted every file
of the repository as input, because a line in each climbs out of its own folder. So any commit, even
of page code alone, tested them again: 619 summed seconds.

## What we did

`scripts/lib/ci/kept-passes/rust-climbs.mjs` follows a climb to the path it names. What it cannot
follow is written in `declared-climbs.mjs` by file, with what is read there and why. A new climb, or
a new path in a declared file, makes the crate count every file again, and the run names the line.

## What it saved

Over the last two weeks' commits, with today's lists:

| Commits that change only | Commits | None of the ten reruns | Mean rerun, of 619 s |
|---|---|---|---|
| page code | 679 | 643 | 15 s |
| documents | 303 | 257 | 57 s |

The seconds add up every test's own time, so the wait on the clock is shorter.

## What we compared it with

Judging from the source alone. It first told us that 603 of the 619 seconds had to rerun, which was
wrong. So we recorded every file the tests open, then ran each crate in a copy that held only its
declared files: all 3,254 tests passed, after the copy showed three bundled files we had missed.

## What it can miss, and when to go back

A crate that starts to ask this repository's Git for its history through a program it runs. CI keeps
no pass and picks its crates by its own rule, so such a miss costs a local surprise. When one
happens, correct the declaration.

## Where the idea came from

The owner asked whether every one of those runs was needed. No outside source.

## Commits or pull requests

`90c49cf364`.
