---
title: "Every change runs every contract test"
doc_type: improvement
status: current
area: process
date: 2026-12-19
result: "260 test files in 24 s for any change, in place of 60 chosen by a list that missed some"
---

# Every change runs every contract test

## The problem

A contract test guards a rule over the whole repository, such as "Japanese text has no space beside
Latin text". Before a merge, CI ran only the contracts that a list or the import graph named. For a
change to one Japanese message file it ran 60, and not the one that reads every Japanese message. In
two months, 40 fixes repaired merged work whose rule existed and had not run; 18 say that the main
branch was broken.

## What we did

Every change now runs all of them, also a change to documents, and the lists are deleted. A contract
often reads files from disk, so no import shows what it reads. The plan is in
`scripts/ci/classify-change.mjs`, the local rule in `scripts/lib/check-rules/contracts.mjs`.

## What it saved

It costs time and gains certainty. All 260 files took 23.8 s on an 18-core Mac with other work
running (2026-12-19, one run). In CI the estimate from earlier runs is about 17 s on each of three
machines, where a chosen part took 5 to 12 s. A planted fault in a Japanese message now fails.

## What we compared it with

Completing the lists: each new rule would need someone to remember them. Running only contracts that
read documents for a change to documents: one more list.

## What it can miss, and when to go back

A rule that is no contract test still runs by its own choice. On 1 January 2027 that cost a round: a test that
reads all of `src/` for a second reader of notes stood beside the code, so no slice ran it, and an
integration branch went red in its one CI run. That test and four like it are contract tests now, and
`unit-test-load-safety.contract.test.ts` refuses a unit test under `src/` that walks the repository.
The tests of our scripts are not held to this. If the suite takes more than a minute
on one CI machine, make its slowest files faster before choosing again.

## Where the idea came from

Our own count of late fixes.

## Commits or pull requests

The commit `chore(ci): run every contract test for every change` and the decision record of
2026-12-19.
