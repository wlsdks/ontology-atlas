---
title: "A small screen repair runs on the cheaper model"
doc_type: improvement
status: current
area: harness
date: 2026-12-23
result: "$0.98 instead of $1.84 for one small repair; equal quality is not shown"
---

# A small screen repair runs on the cheaper model

## The problem

Every builder ran on Opus. Builders were 58% of what our agents cost, and many of their tasks are
small: the cause is known and a test already fails.

## What we did

A small repair of a screen now goes to Sonnet at `high` effort. The command that writes a builder's
brief looks at the files the builder will own and prints which model to use: one Rust file, one
script or one file where untrusted input meets a capability keeps Opus. The rule is in
`docs/engineering/agent-effort.md`, the check in `scripts/harness/brief-new.mjs`.

## What it saved

We built four real repairs again, eight times with each model, on 2026-12-22. A build cost $0.98 on
Sonnet at `high` and $1.84 on Opus at `medium`. Reviews found 0.13 high, 1.38 medium and 2.25 low
faults in a Sonnet build, and 0.50, 1.75 and 2.38 in an Opus build.

## What we compared it with

Haiku was cheaper ($0.35) and left more high faults (1.00). Sonnet at `low` and `medium` left 0.75.

## What it can miss, and when to go back

The reviewer that counted the faults later missed most real ones, so the price is shown and equal
quality is not. Small repairs are about 2% of the cost of all builders, so the saving is small too.
Of the first three real slices, two went back once. Go back if Sonnet needs more than one message
from the lead for each slice; `pnpm harness:tokens` prints it.

## Where the idea came from

The owner's question whether every build needs Opus.

## Commits or pull requests

[The experiment](../../experiments/2026-12-22-replay-of-four-real-fixes.md) holds every figure.
