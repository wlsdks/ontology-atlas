---
title: "`main` is checked at most once an hour, not after each merge"
doc_type: improvement
status: current
area: process
date: 2026-12-25
result: "estimated from one hour with ten merges: checking main from 116 machine minutes to about 38; not measured after the change"
---

# `main` is checked at most once an hour, not after each merge

## The problem

Between 14:19 and 15:21 UTC on 24 December 2026 ten changes were merged. Checking `main` after them used
116 machine minutes. Each merge started five sets of checks, although a pull request had just passed most
of the same tests: the website was built ten times, and an empty installation on Windows ran nine times.

## What we did

One small workflow starts the five sets together, for every merge since the last start. After a merge,
`pnpm pr:land` asks for it when none started for an hour. A repair of a broken `main` asks for it at
once, because every other landing waits for the answer, and so does a landing that is held while nothing
has checked the newest commit. A commit that already has a run starts nothing.
A new release reaches the website without waiting.

A schedule asks every hour too, but only as a second way: from 19 to 24
December GitHub started our job planned for every six hours up to five hours late, left some starts out,
and was once silent for 13 hours. From 30 October to 8 December it started none at all.

The parts are `.github/workflows/main-checks.yml` and `startMainChecks` in
`scripts/lib/landing/pr-land/main-health.mjs`.

## What it saved

**Estimated.** The middle column sums the recorded job times. The last one takes one run for the ten
merges together. Our planner gives that run four machines; we counted 6.4 minutes for each, the most a
machine used that hour.

| Machine minutes | After each merge | Once an hour |
|---|---|---|
| Tests of `Checks` | 56.2 | 25.7 |
| Planning them and building two helper programs | 12.1 | 4.3 |
| Installation on Windows | 7.0 | 0.8 |
| Rust on Linux | 17.1 | 4.0 |
| Website | 17.8 | 1.8 |
| Package audit, adapter list, the rest | 5.8 | 0.6 |
| The new start | 0 | 0.3 |
| **All** | **116** | **about 38** |

The tests do not become ten times fewer, because one run for ten merges has more to test than a run for
one. Two starts can fall into one hour, when the schedule comes shortly after a landing.

## What we compared it with

A schedule in each of the five workflows: five clocks that GitHub starts late, each with its own rule
for an unchanged `main`. One run that calls the five: an outside change in one of them would make the
whole run red and stop merging.

`main` also stores two built helper programs for pull requests. Storing them after each change of their
code would cost as much as it saves: in twelve hours three merges changed them and seven pull request
runs followed within an hour, each of which would build for about 2.5 minutes.

## What it can miss, and when to go back

A fault that only the joined code shows is found up to an hour later, with several merges to look
through. The last merge of an evening can wait until GitHub's schedule or the next landing comes; a new
agent session names it once the last start is two hours old. Go back if faults on `main` stop merging for more than an hour
twice in a week, or if a day's records do not show `main` at less than half its minutes.

## Where the idea came from

Our own records of the hour, and [the whole run every four hours](one-whole-run-checks-windows-and-macos.md).

## Commits or pull requests

The commit that added this file. The minutes are the summed job times GitHub lists for the runs that
pushes to `main` started in that hour.
