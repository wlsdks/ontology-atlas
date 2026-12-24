---
title: "The new structure was tried against the old one, and lost"
doc_type: improvement
status: current
area: process
date: 2026-12-24
result: "more lines by hand in all three changes (a new failure: 68 added against 42); 4 of 5 planted mistakes caught against 2"
---

# The new structure was tried against the old one, and lost

## The problem

Atlas is to gain a great many small features, built by agents side by side, and to drop some again. The
new structure was made for that. More than ten steps of it were built before anyone had measured whether
a small change got cheaper.

## What we did

An agent made the same three small changes in the old way and in the new one, and planted the same
mistakes in both. The rule was written first: the new way loses if it needs as many files or lines by
hand, or catches no more mistakes. The full account is
[the experiment post](../../experiments/2026-12-24-architecture-change-trial.md).

## What it saved

It lost. In added lines the middle change took 68 by hand against 42. In added and removed lines, as the
rule said, all three took more. It caught 4 of 5 mistakes where the old way caught 2.

We kept the structure for what it catches, not for its cost. The plan got seven new steps, S31 to S37.
Taking out one small feature had touched 37 files and left five stored settings behind;
[one step](../architecture/a-small-feature-is-one-folder-and-one-line.md) is for that.

## What we compared it with

Going on without a trial, or asking for opinions. Neither would have shown the missing sentence.

## What it can miss, and when to go back

The first summary was too kind. It gave the new way 52 s of checks against 31 s, from two different
features, and called the lines cheaper for a read. Comparing each figure with its log corrected both.

One author made both sides, once. S34 was built the same day: a new operation is
[one shared line](../architecture/an-operation-is-registered-by-one-line.md) in place of six, and
[a missing sentence fails](../architecture/a-failure-without-a-sentence-is-refused.md). The trial was not
repeated, so whether the new way still loses is not known. If it does, better tools are not the answer.

New rules came with it: a step lands within a day, and a check follows a real fault. Landing can still
wait: that day a job of another branch got no macOS machine from CI (run 51491094064).

## Where the idea came from

Fixing the losing rule before a trial is a common practice.

## Commits or pull requests

`cececb43cb`, in pull request #5056, not merged when this was written.
