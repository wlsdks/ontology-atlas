---
title: "Pull requests do not wait for macOS"
doc_type: improvement
status: current
area: process
date: 2026-12-24
result: "expected: the slowest tenth of pull request checks from 58 minutes to about 15; not measured yet"
---

# Pull requests do not wait for macOS

## The problem

GitHub gives a free project few Mac machines. Of 118 pull request runs with Mac checks from
2026-12-20 to 23, 48 got no Mac at some point and had to be started again. The runs that passed took
58 minutes or more in the slowest tenth, against 15 without the Mac checks. In the 118 runs one
failure was a defect only the Mac found.

## What we did

The Mac checks run every hour on `main`, on all Rust code. A pull request runs them only when it
changes code that only a Mac uses, the Rust version or this workflow. Windows and Linux still check
every pull request. When no Mac result has come for six hours, the next landing starts one, and every
new agent session is told. The rule is in `scripts/ci/rust-impact.mjs` and
`scripts/ci/rust-macos-files.mjs`.

## What it saved

Expected, not measured: the times without Mac checks above. By the last 300 merges, 27 of 109 that
changed Rust would still have waited for a Mac.

## What we compared it with

Waiting only for files with any Mac branch: 27 of 46 Rust merges touch one, so most of the wait
stayed. Paid machines: not free. Splitting the Mac tests over more machines: needs more of what is
missing.

## What it can miss, and when to go back

A Mac defect reaches `main` and is found up to an hour later. A release still tests every system on
its own commit. Go back if, by 2026-12-31 to 2027-01-07 measured the same way, the slowest tenth is
not under 20 minutes, or Mac-only defects reach `main` more than twice a week.

## Where the idea came from

The public workflow files of two busy open-source projects under the MIT licence, Orca and OpenClaw,
which run their full or Mac checks on `main` by the hour. Read, not copied:
[what we learned](../../research/2026-12-24-merging-many-small-changes.md).

## Commits or pull requests

The pull request that added this file holds the measurement.
