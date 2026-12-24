---
title: "Two build caches cost more than they gave"
doc_type: improvement
status: current
area: process
date: 2026-12-25
result: "6 of the 10 GB cache store free again; the check of the app on Linux about 7 minutes (calculated) instead of 8 to 15 when its cache does not match"
---

# Two build caches cost more than they gave

## The problem

GitHub keeps 10 GB of caches for a repository and deletes the entry used longest ago when there are
more. On 25 December 2026 the store held 10.28 GB, and the entry unused for the longest time had been
used 50 minutes before. Two entries of one job, the app's check on Linux, were 6.3 GB of it.

They had grown. The same job's entry was 1.47 GB on 15 December, 2.66 GB on the 24th and 3.64 GB six
hours later. When a build setting changes, Cargo compiles every library again into a new folder beside
the old one. The cache action then deletes by the library's name, not by what the build used, so the
old folder stays in the next entry and in every one after it.

## What we did

We asked of each Rust cache what it saves when it matches, and what it costs when it does not, and
removed two:

- the app's check on Linux, which loses by the figures below;
- the app's tests on Windows, which gained nothing in the runs we saw, for an entry of 2.4 GB.

The caches of the two lint jobs, the macOS tests, the portable crates and the helper programs stay.

## What it saved

**Measured** in runs of 24 December, seconds for restoring, building, testing and saving:

| Job | Cache matches | Cache is of other settings | No cache |
|---|---|---|---|
| App's check on Linux | 275 | 433 without a save, 823 with one | not seen; 365 is the same build without restore and save |
| App's tests on Windows | not seen | 1,634 | 1,561 |
| Lint on macOS | 123 | not seen | 338, and 35 to save |
| Tests on macOS | 829 | not seen | 1,140, and 34 to save |
| Lint on Windows | 147 | 359, and 72 to save | not seen |

The Linux cache matched in one of four runs. It gave 90 s then, and took 68 to 458 s in each of the
others. Saving alone took 390 s once: the job's container has no `zstd`, so `tar` packed 3.6 GB with
`gzip`.

For Windows no run with a matching cache was seen, and a test failed in both runs of the table. The
workflow's own estimate is that a cold build adds three minutes there, while restoring took 75 to 104 s
each time: a gain only if the cache matches in about half of the runs.

**Calculated**: over those four runs the Linux job loses about 8 machine minutes less. The gain for other
jobs, whose entries now live longer, is not measured: 10 of 23 plan jobs that built a program on that
day found no Rust cache, but a changed key explains some of them too.

## What we compared it with

- Installing `zstd` in the container: saving gets faster, but the entry still grows and still helps one
  run in four.
- Deleting unused folders before each save: more code to keep, for 90 s a day.

## What it can miss, and when to go back

A week without a change of the build settings would let the Linux cache match more often. Go back if the
job runs more than about five times for each such change, and then with an entry that starts empty. The
same holds for the Windows tests if they become slower than the 1,561 s above.

## Where the idea came from

The sizes GitHub lists for our own repository, and the cache action's
[cleaning step](https://github.com/Swatinem/rust-cache/blob/v2.9.3/src/cleanup.ts) (LGPL-3.0; read, not copied).

## Commits or pull requests

Branch `perf/no-cache-that-costs-more`. Runs 51634149242, 51646655373 and 51650848734. Earlier work on
the same caches: [Rust build caches are found again](rust-build-caches-are-found-again.md).
