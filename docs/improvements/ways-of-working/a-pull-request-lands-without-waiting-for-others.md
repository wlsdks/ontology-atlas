---
title: "A pull request lands without waiting for the others"
doc_type: improvement
status: current
area: process
date: 2026-12-24
result: "estimated: 85 machine hours for a day that took 159; measured on the first evening: 12 pull requests merged 9 to 78 minutes after opening"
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

**Estimated** from the records of that day: about 85 machine hours instead of 159.

**Measured on the first evening** (#5123 merged at 20:22 Korean time): 12 pull requests were opened and
merged by 23:07. From opening to merge they took 9 to 78 minutes, 17 in the middle. That is not the same
measure as the 15 and 66 minutes above, which start at the request to land, and it leaves out what was
still open. The machine hours of a day are not measured.

What held them up was no longer a line:

- **A red `main`.** One unsteady test failed there twice. The first time, three green pull requests waited
  12, 23 and 24 minutes, then merged within 2 minutes 4 seconds of one another (#5126, #5134, #5138).
- **Conflicts.** #5145 changed 46 files and met three conflicts in 20 minutes. The line had hidden this,
  because it kept others out while one was tested. Each conflict started its checks again.

Two landings earlier that day, still under the old rules, show what is left. #5120 took 5 minutes from the
start of its last checks to the merge and 9.8 machine minutes. #5119, which changed only scripts, took 16
and 62.4: its required checks were green after 2.9 minutes, and the rest was the Windows tests of all Rust
code.

## What we compared it with

[Checking each pull request alone before it joins a train](a-pull-request-is-checked-before-it-joins-a-train.md):
it stops one bad change from taking others down, but the wait stays.

## What it can miss, and when to go back

Rust code or screens that break only together are found on `main`, after the merge. Go back if, over the
first 50 landings, that turns `main` red more than once a day, or the middle landing is not under 25 minutes.
On the first evening `main` was red three times: twice from one unsteady test, once from a test that read
the real clock. None came from two changes that failed only together.

## Where the idea came from

Our own records: the landings that did not queue were the fast ones.

## Commits or pull requests

#5123 and its decision record.
