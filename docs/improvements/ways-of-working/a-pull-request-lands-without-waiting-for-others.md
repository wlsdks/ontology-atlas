---
title: "A pull request lands without waiting for the others"
doc_type: improvement
status: current
area: process
date: 2026-12-24
result: "expected, not measured: 85 machine hours for a day that took 159, and no wait in a line"
---

# A pull request lands without waiting for the others

## The problem

Green pull requests stood in a line and were tested again together, in a group called a train. Of 40
ordinary landings on 24 December 2026, the 15 that did not queue took 15 minutes from the request to the
merge, in the middle; the 25 that queued took 66. A queued one spent 16 minutes in checks, 24 behind other
trains, 17 in trains that were thrown away and 9 waiting for a machine. Trains thrown away used 56.6 of the
day's 159 machine hours.

The line guarded against two changes that pass alone and fail together. From 21 to 24 December that
happened at most 4 times in about 130 landings.

## What we did

We removed the line. A pull request waits for its own checks only. When `main` has moved since, the
landing merges both in a temporary copy on the computer that asked, runs the tests both sides reach and
every contract test, and merges. A conflict or a failure goes back to the author. While `main` itself
fails, only its repair may merge. The code is in `scripts/lib/landing/pr-land/merge-green.mjs` and
`own-ci.mjs`.

## What it saved

Not measured yet. Counted from the records of that day, we expect about 85 machine hours instead of 159.

Two landings of the same day, still under the old rules, show what is left. #5120 took 5 minutes from
opening to merge and 9.9 machine minutes. #5119, which changed only scripts, took 16 and 62.4: its required
checks were green after 2.9 minutes, and the rest was the Windows tests of all Rust code.

## What we compared it with

[Checking each pull request alone before it joins a train](a-pull-request-is-checked-before-it-joins-a-train.md):
it stops one bad change from taking others down, but the wait stays.

## What it can miss, and when to go back

Rust code or screens that break only together are found on `main`, after the merge. Go back if, over the
first 50 landings, that turns `main` red more than once a day, or the middle landing is not under 25 minutes.

## Where the idea came from

Our own records: the landings that did not queue were the fast ones.

## Commits or pull requests

The commits of 2026-12-24 that remove the line, and their decision record.
