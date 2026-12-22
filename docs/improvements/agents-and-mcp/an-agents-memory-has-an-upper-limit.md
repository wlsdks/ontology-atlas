---
title: "A coding agent's conversation is shortened at a fixed size"
doc_type: improvement
status: current
area: harness
date: 2026-10-10
result: "expected: 38 % of the tokens read, with the first limit; not measured after"
---

# A coding agent's conversation is shortened at a fixed size

## The problem

A coding agent reads its whole conversation again at every step. Without a limit of ours, ours grew
to 415,000 tokens for each step in one role and 511,000 in another. Reading old text again was 65 %
of the cost.

## What we did

The conversation is now summed up when it reaches a limit. Each kind of agent also has a maximum
number of steps and a short list of tools it may use, since the description of each tool is read
too. `docs/engineering/agent-effort.md` holds the settings and their reasons.

## What it saved

We replayed old sessions with a limit of 200,000: 38 % of the tokens. An agent with a short tool
list started with 29,055 tokens in place of 49,483. These are from 2026-10-09; nothing was measured
in later sessions.

## What we compared it with

200,000 and 400,000. One day later we chose 400,000, because the quality of the answers mattered
more than the price. Since Opus 5.6 the tool's own limit is also 400,000; ours still holds for a
conversation that is resumed or starts on a schedule.

## What it can miss, and when to go back

A summary loses details. When an agent repeats a question it had already answered, the limit may be
too low.

## Where the idea came from

Our own count over a week of sessions.

## Commits or pull requests

Commits `4a422b0817` and `df54b888e5`.
