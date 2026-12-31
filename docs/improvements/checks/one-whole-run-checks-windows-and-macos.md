---
title: "One run every four hours checks Windows, macOS and the app on Linux"
doc_type: improvement
status: current
area: process
date: 2026-12-24
result: "estimated from past runs: a pull request from 71 machine minutes to 26; measured: one whole run took 69; no full day is measured yet"
---

# One run every four hours checks Windows, macOS and the app on Linux

## The problem

On 24 December 2026 the 27 pull request versions we counted used 71 machine minutes each. 45 of them went
to the Rust checks on Windows, on macOS and of the app on Linux; the Windows tests alone, spread over
three machines, took 26. Each merge then paid for much of it again on `main`.

The cause is shown by the job records: almost any change to Rust started all of these jobs, because the
app depends on every other part. macOS had already left most pull requests that morning, and an unusual
share of these still touched code that brought it back.

## What we did

No pull request and no merge starts those jobs. One whole run of `main` does them every four hours, for
all Rust code at once, and skips when the code is the same as in a run that passed. An author can start
the same run on a branch by hand. The Windows tests went back to one machine, because nobody waits for
them and three machines build everything three times.

A red whole run stops no merge. Each landing and each new agent session names the failed job and what
merged since the last green run. A release still needs a green one of exactly its own code. The rules are
in `.github/workflows/windows-beta-check.yml`, `scripts/ci/rust-impact.mjs` and
`scripts/lib/landing/pr-land/main-health.mjs`.

## What it saved

**Estimated.** Taking those jobs out of that day's records leaves 26 minutes for a pull request (from 71)
and 21 for a merge (from 57). A whole run adds 55 to 80 minutes, about three times in the 11.4 hours
counted.

**Measured on the first evening, 24 December.**

| What | Machine minutes | Source |
|---|---|---|
| The first whole run of `main`, green everywhere | 69 | run 51593981421 |
| of that, the Windows tests on one machine | 22.6 | the same run |
| The Windows tests on one machine, on the branch | 18.2 | run 51583871998 |
| This change's own last version, which planned nearly every other test | 33.5 | #5143 |

The whole run lies inside its estimate. The average of a pull request is not measured. Two small ones
merged just after took 13.1 and 9.6 minutes (#5147, #5149), but that shows no gain: two that touched no
Rust took 9.7 and 8.8 before the change (#5126, #5138). The gain is in changes to Rust. We compare with a
real day once one has passed.

## What we compared it with

[macOS every hour](macos-is-checked-hourly-on-main.md): it left Windows, the larger part, on every pull
request. Fewer Rust parts per change: the app is still in nearly all of them. Once a night: up to a day's
merges would lie on a defect.

## What it can miss, and when to go back

Before a merge, the app's own Rust tests run only on the author's computer. A defect of another system
reaches `main` and is found up to four hours later, with several merges to look through. Go back if more
than two whole runs a week are red from a merged change and stay red for over a day, or if one holds a
release.

GitHub gave the macOS lint of the branch's run no computer for 15 minutes, and that run ended red. Only
the run waited, no merge.

On 29 December 2026 macOS left this run too: in three days it had taken 130 minutes of the scarcest
computers for `main` alone. A release's preparation asks for macOS once. The Windows tests, which had grown
to more than the 40 minutes one machine may take, are again shared, but built only once
([how](windows-tests-are-built-once.md)).

On 31 December 2026 two short parts went back to pull requests, the Windows lint and compiling the app on
Linux, and a red whole run got a time limit
([why](a-merge-waits-only-for-its-short-checks.md)).

## Where the idea came from

Our own records of the day. That large projects test some systems after the merge is in
[what we learned](../../research/2026-12-24-merging-many-small-changes.md).

## Commits or pull requests

#5143 and its decision record. The minutes are the summed job times of one commit, as GitHub lists them.
