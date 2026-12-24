---
title: "The slowest Windows tests ask less of Git and the disk"
doc_type: improvement
status: current
area: process
date: 2026-12-24
result: "the changed tests take 0.3 to 0.8 of their time on a Mac; on Windows 280 to 370 of 3,479 s expected, about 90 s sure once measured"
---

# The slowest Windows tests ask less of Git and the disk

## The problem

On Windows the Rust tests take 3,479 s summed, on three machines. In 15 job logs a Git start cost
about 35 ms there. We counted every start on a Mac and looked at what the slow tests repeat (shown).

## What we did

- A folder in no repository no longer makes the app ask Git which programs its settings name
  (`is_surely_in_none` in `crates/hardened-git/src/repository_files.rs`).
- Tests start no Git housekeeping (`crates/test-git-settings/git-config`).
- The search tests read the files once for all their words.
- Counting groups on the map no longer searches a list at every step around a hub.
- Outside libraries that parse Rust and sort Korean are built optimised.

## What it saved

An 18-core Mac, four tests at a time, two rounds of two runs each way in turn, the shortest of four.
Other work ran beside it, and the whole suite's time did not change beyond its spread (343 to 402 s).

| | Before | After |
|---|---|---|
| Source rules, three tests | 29.4 s | 14.1 s |
| Search index and its rows | 65.1 s | 35.9 s |
| Large folder with a hub | 3.8 s | 1.0 s |
| Unfinished writes over MCP | 8.3 s | 6.5 s |
| Starts by the app in Git tests | 60,080 | 55,454 |
| Hidden housekeeping starts | 1,451 | 0 in the three groups with half of them |

**Windows, estimated** from its logs: 280 to 370 s less, so 3,110 to 3,200 s in all.

**Windows, measured** (runs 51574496478 and 51574540043 of `main`, 51575230835 of #5134): `main` took 3,574
and 3,062 s for the same 4,513 tests, this change 3,206 s. That fits the estimate only by chance, because the
two runs of `main` differ by 512 s. The changed tests did get faster: the source rules 77 and 54 s, then 31;
the unfinished writes 99 and 95 s, then 60. The search index did not: 83 and 74 s, then 78. The sure
gain is about 90 s. The app's own tests, 62 % of the sum, did not change.

## What we compared it with

Optimising our own crates: each build compiles them again, for up to 18 s more each. Two machines:
the slower would test for about 400 s, the slowest of three for 306 s.

## What it can miss, and when to go back

With broken personal Git settings and no repository, the error now comes from the command itself, and
settings that never finish reading hold a run for its own time limit, no longer for 10 seconds. If
Atlas overlooks a repository, start at `is_surely_in_none`.

## Where the idea came from

Our own count and samples.

## Commits or pull requests

#5134: `7831167cd9`, `4016f3d107`, `58f860fc7f`, `7d1346bcf0`; the libraries
are in `be79a41d18`.
