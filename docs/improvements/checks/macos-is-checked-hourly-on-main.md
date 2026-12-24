---
title: "Pull requests do not wait for macOS"
doc_type: improvement
status: current
area: process
date: 2026-12-24
result: "expected: the slowest tenth of pull request Rust checks from 58 minutes to about 15; after it, too few runs yet"
---

# Pull requests do not wait for macOS

## The problem

Of 118 pull request runs with Mac checks from 2026-12-20 to 23, 48 got no Mac at some point and had to
be started again. The runs that passed took 58 minutes or more in the slowest tenth, against 15
without the Mac checks. One failure in the 118 was a defect only the Mac found.

Many sessions at once make it worse: an account like ours gets at most five Mac jobs at a time and
each run asks for two. Whether that limit or a shortage at GitHub took the 48 is not known.

## What we did

The Mac checks run every hour on `main`, on all Rust code. A pull request runs them only when it
changes code that only a Mac uses, the Rust version or this workflow. When no Mac run has started for
six hours, the next landing starts one. The rule is in `scripts/ci/rust-impact.mjs` and
`scripts/ci/rust-macos-files.mjs`.

## What it saved

Before, measured: 57.7 minutes in the slowest tenth of 68 green Rust runs, reruns included
([the state before](../../experiments/2026-12-24-checks-and-landings-before-the-changes.md)).
After, expected: about 15. The seven green runs until 2026-12-24 01:36 UTC, with 33.3, are too few to
judge. Of the last 109 merges that changed Rust, 27 would still have waited for a Mac.

The first day shows the weak place. The change was merged on 2026-12-23 at 20:48 UTC. Five hourly runs
were due by 01:30 UTC; the first appeared at 01:35, and at 01:44 it still waited for a Mac. Until then
`main` relied on runs that landings started; the first of them waited 29 minutes for a Mac and passed.

## What we compared it with

Waiting for every file with a Mac branch: 27 of 46 Rust merges touch one, so most of the wait stayed.
Paid machines: not free. More machines for the Mac tests: needs more of what is missing.

## What it can miss, and when to go back

A Mac defect reaches `main` and is found an hour later, or more when the hourly run does not come. A
release still tests every system. We measure again about 2027-01-07, from raw data saved at every
stage: GitHub already returns no run for the days just before 2026-12-19. Go back if the slowest tenth is
not under 20 minutes, or Mac-only defects reach `main` more than twice in a week.

## Where the idea came from

The public workflow files of Orca and OpenClaw, two open-source projects under the MIT licence. Read,
not copied: [what we learned](../../research/2026-12-24-merging-many-small-changes.md).

## Commits or pull requests

Pull request #4980 and its decision record. The first day: runs 51483774973 (hourly) and 51438415496
(started by a landing) of `windows-beta-check.yml`.
