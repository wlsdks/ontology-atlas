---
title: "A pull request is checked by itself before it joins a train"
doc_type: improvement
status: superseded
superseded_by: docs/improvements/ways-of-working/a-pull-request-lands-without-waiting-for-others.md
area: process
date: 2026-12-24
result: "replayed: 45 of 64 lost trains would not have been lost; not measured after the change"
---

# A pull request is checked by itself before it joins a train

## The problem

A train carries several waiting pull requests through one CI run. From 21 to 24 December 2026, 52
trains merged and 64 were closed without merging. A pull request that landed by train waited 66
minutes in the middle, 111 on average and 239 in the slowest tenth (71 pull requests).

Two causes are shown. For 17 of the 18 pull requests taken out alone after a real failure, we found no
earlier CI result: their first check was the train, where a failure also stopped the others. And 19
trains were lost because GitHub had no Mac to give: 757 minutes on the clock.

## What we did

This was in use for less than a day. The same day the trains were removed
([why](a-pull-request-lands-without-waiting-for-others.md)); the 10 minutes for a Mac stay.

A pull request first passes its own CI. Only a green one can join a train; a red one goes back to its
author and no train sees it. When only a Mac is missing, the landing waits 10 minutes after the last
other check, then merges, and says so. The run on `main` asks for a Mac again, and `pnpm main:health`
names it until the Mac checks pass. The code was in
`scripts/lib/landing/pr-land/check-state.mjs` and `train-conductor.mjs`.

## What it saved

Not measured yet. Replayed, train by train, on the job records of the 64: 45 avoided, 17 not, 2
unclear. An earlier replay without these losses gives 23 to 45 minutes in the middle instead of 66.
Part of the Mac gain came one day before, when
[most Mac checks left pull requests](../checks/macos-is-checked-hourly-on-main.md).

## What we compared it with

Smaller trains: a bad change still takes others down. Waiting longer for a Mac: that was the loss.

## What it can miss, and when to go back

Each queued pull request costs one more CI run. Two that are fine alone can still fail together. A Mac
defect can reach `main`. The decision record names the figures that would undo it.

## Where the idea came from

Our own replay of four days of trains.

## Commits or pull requests

The commit that adds this file, and its decision record of 2026-12-24.
