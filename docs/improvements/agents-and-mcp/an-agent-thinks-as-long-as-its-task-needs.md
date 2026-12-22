---
title: "Each agent works at an effort level we measured for its model"
doc_type: improvement
status: current
area: harness
date: 2026-12-22
result: "18 % less for a build and about 27 % less for a review on planted faults, with the same faults found"
---

# Each agent works at an effort level we measured for its model

## The problem

An effort level tells a model how long to think and check. Ours were chosen on older models. Opus
5.6 changed what each level means, and the agent that builds code was 58 % of what our helper agents
cost between 2026-12-11 and 2026-12-22.

## What we did

We ran the agents on small tasks with planted faults at two levels and kept the lower one where it
found as much. The reviewer went from `xhigh` to `high` and the builder from `high` to `medium`. A
piece of work whose mistake is costly still asks for `high`. We also cut the team document that
every agent was told to hold from 28,553 to 9,013 bytes, because 1 of 35 builders had opened it.
`docs/engineering/agent-effort.md` holds the levels and their reasons.

## What it saved

The reviewer found 6 of 6 faults with no false alarm at both levels: $3.26 at `xhigh` (one run),
$2.33 to $2.48 at `high` (three runs). The builder's first step cost about $0.35 at `medium` and
$0.43 at `high` (three runs each) and left no more faults. Measured on 2026-12-22 on a busy Apple M5
Pro. Real work was not measured.

## What we compared it with

The original instructions at `high`. They cost more, about $0.62 for the same step.

## What it can miss, and when to go back

The tasks are small, and the reviewer had no fault left to miss. With the shorter instructions, 8 of
9 builders left one fault the task did not name; with the original ones, 2 of 3 did. Go back when
builders need a second round of fixes more often than before.

## Where the idea came from

Anthropic's guide for Opus 5.6, which says to compare levels on your own tasks.

## Commits or pull requests

[The experiment](../../experiments/2026-12-22-effort-levels-on-opus-5-6.md).
