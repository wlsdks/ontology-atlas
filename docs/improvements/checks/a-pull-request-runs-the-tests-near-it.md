---
title: "A pull request runs the tests near its change, and main runs the others"
doc_type: improvement
status: current
area: process
date: 2026-12-25
result: "eight ordinary pull requests: 27 % less time in unit and screen tests, calculated"
---

# A pull request runs the tests near its change, and main runs the others

## The problem

A small change started a third to a half of all test files. Eight ordinary pull requests of 25
December 2026 ran 281 to 1,061 of 2,079. Most of those tests stood three or more imports away, behind a
file many screens share, and a test that far away almost never failed for the change.

## What we did

A pull request runs a test when one of these holds (`scripts/ci/near-tests.mjs`):

- it stands within two imports of a changed file, or is itself changed;
- it reads a changed file, or shows a changed text, without importing it;
- it takes under half a second;
- it is the nearest test of a changed file that has none within two imports.

The others run on main. Its next run, due at most once an hour, compares with the last commit
that passed, and starts every test the merges since then reach. A red main holds every merge, so there a
file that failed runs once more in a new process, and one that then passes is named on the run
(`scripts/ci/failed-once.mjs`). Vitest's own retry would not do: it stays in the same process, where a
fault of the first use passes the second time. Until now main took over the pass of a pull request with
the same files; it no longer does, or the far tests would run nowhere. Every contract test still runs on
every pull request, and landing on a moved main still runs the tests both sides reach.

## What it saved

**Calculated** from the measured seconds of each file in those eight runs, added up: 5,419, then
3,953, 27 % less. That is about one machine minute a pull request.

## What we compared it with

We asked 449 failed runs up to 24 December which rule would have run the test that failed. They hold 21
real faults in unit tests.

| Rule | Faults missed | Less unit test time on 24 December |
|---|---|---|
| Within two imports, or quick (chosen) | 0 of 21 | 36 % |
| Within two imports | 1 | 37 % |
| Within one import, or quick | 3 | 70 % |
| The nearest tests, up to 120 s in all | 0, but 5 with the 120 s scaled to today's larger suite | 60 % |
| Within three imports | 0 | 18 % |

## What it can miss, and when to go back

GitHub starts a schedule late or not at all, so the last merge of a day can wait for the next one's run.

None of 21 still allows up to about one fault in seven. Such a fault reaches main and holds every
merge until it is repaired, half an hour in the median so far. A repair of such a fault may not run the
failed test on its own pull request, so run it by name first. Go back if main is red on a test its pull
request left out more than twice in 14 days.

## Where the idea came from

Our own failed runs. Large projects do the same with a full run after the merge; we read how, and
wrote our own.

## Commits or pull requests

Branch `perf/far-tests-run-on-main`.
