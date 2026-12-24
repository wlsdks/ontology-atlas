---
title: "Parallel work lands in small parts, and at most four join in one branch"
doc_type: improvement
status: current
area: process
date: 2026-12-24
result: "not measured yet; before it, two to four joined parts reached main in 0.9 hours, five to ten in 4.3"
---

# Parallel work lands in small parts, and at most four join in one branch

## The problem

Many agents each finish a part of a larger change. When every part had its own full CI run, the day
went into waiting, and ten agents running every check brought a machine with 12 cores to a load of
104. When all parts joined one branch instead, the branch grew, early parts waited for the last one,
and one of 490 files took hours to land.

## What we did

On 2026-11-21 parallel parts began to join in one branch, with light checks for each part and one CI
run for all. Since 2026-12-24 a part that works alone gets its own pull request again. Parts that need
each other share a branch of at most four. `scripts/landing/integration.mjs` refuses a fifth unless a
reason is given, and the pull request shows that reason.

## What it saved

After: not measured yet. Before, measured over the 300 merges up to the change (medians):

| Joined parts | Merges | Files | Hours from first commit to `main` |
|---|---|---|---|
| one | 146 | 5 | 0.2 |
| two to four | 115 | 15 | 0.9 |
| five to ten | 18 | 163 | 4.3 |
| over ten | 21 | 236 | 8.6 |

That size makes a landing slow is likely, not shown: large features may explain both. If it is the cause,
the limit acts on it, because a finished part waits for at most three others.

## What we compared it with

One pull request for each part, given up in November because landing took all day. Since then CI runs
fewer checks for a small change.

On 2026-12-24 one trial went the other way and joined 19 parts: 239 minutes to `main`, of which 138 went
into taking in other landings and the queue. It does not settle the limit; the figures are in
[the post](../../experiments/2026-12-24-nineteen-branches-in-one-landing.md).

## What it can miss, and when to go back

More pull requests need more CI machines, and a free account runs 20 jobs at once. We measure again on
2027-01-07. Go back if the median merge is still over 6 files (12 before), more than one joined branch
in five gives a reason for a fifth part, or waiting for machines makes the median pull request slower
than 15 minutes.

## Where the idea came from

Our own count, and [how busy projects merge](../../research/2026-12-24-merging-many-small-changes.md).

## Commits or pull requests

Commit `a58bfce774`; pull request #4981 and its decision record, which hold the table.
