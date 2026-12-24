---
title: A change takes as few CI machines as its work needs
doc_type: improvement
status: current
area: process
date: 2026-12-24
result: "expected, by arithmetic over 21 past runs: a change takes 17 machine minutes instead of 26 (median), a small one 3 to 4 instead of 7 to 9; not measured in CI yet"
---

# A change takes as few CI machines as its work needs

## The problem

On 24 December 2026, 21 runs of `Checks` for pull requests took 477 machine minutes. Two causes were shown:

- **Start-up.** A run started up to eleven jobs. Each spent 27 to 66 s on the checkout and the
  installation before its work, and a small change had 78 s of tests.
- **The whole test suite.** 14 of the 21 ran all 2,040 test files. Vitest runs every test when a file its
  configuration is loaded from is named. Eight changes only edited a message: the planner then named
  a file that reads the messages and is part of that configuration. Four added a line to a list inside
  the configuration. Two edited the planner itself.

## What we did

- One job prepares, then says how many machines the change takes: one, and one more for each further four
  minutes of tests. A machine is prepared once and runs its checks beside each other.
- A configuration file that only reads a changed file is replaced by the tests that import it, and the
  list is a data file now (`scripts/ci/classify-change.mjs`, `scripts/ci/run-ci-lane.mjs`).
- The size of the release program is measured before a release, not on a pull request.
- Of the pushes to `main` that wait, only the newest runs. It checks everything since the last green one.

## What it saved

Computed, not measured. The 21 runs come to 302 machine minutes instead of 477, the median to 17.3
instead of 26.1. The computation assumes how much checks slow each other on one machine.

## What we compared it with

- One machine for every change: a large one would wait 4 to 6 minutes longer.
- A machine for each kind of check, as before: small changes paid mostly for start-up.

## What it can miss, and when to go back

A program over its size limit is found at the release. After a red push to `main`, all merges since the last
green one are candidates. Go back if a check fails only because another ran beside it.

## Where the idea came from

[Vitest's list of files that rerun every test](https://vitest.dev/config/forcereruntriggers) and
[GitHub's rule that a group keeps one waiting run](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency).

## Commits or pull requests

Runs 51548317635 to 51578637266 of `Checks`, and this change's commits.
