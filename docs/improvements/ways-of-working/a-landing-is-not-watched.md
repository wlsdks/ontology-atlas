---
title: "Nobody watches a merge that reports its own end"
doc_type: improvement
status: current
area: process
date: 2026-12-22
result: "effect not measured yet; watching was about a fifth of what the lead agents cost"
---

# Nobody watches a merge that reports its own end

## The problem

`pnpm pr:land` waits for the checks of a pull request and then merges it, often for many minutes. The
lead agent looked at its log, asked GitHub, or slept and looked again. An agent reads its whole
conversation again at every step, so a look that returns one line costs as much as a real step. In
14 days, 35 lead sessions spent 2,348 steps on this, about a fifth of their cost.

## What we did

`.claude/rules/git.md` says to start the merge and any long job in the background and go on, or to
end the turn. The program that runs the agent reports when the job ends. Until then the agent does
not read the log, sleep or ask GitHub.

## What it saved

Not measured. The figures above are from before the change (2026-12-08 to 2026-12-22, counted from
the sessions' own records). We compare the same count on 2027-01-05.

## What we compared it with

Making the merge itself faster, which earlier changes did. It does not help while each minute of
waiting is still looked at.

## What it can miss, and when to go back

A job that hangs never reports its end. `pnpm pr:land` has limits of its own, and a person still sees
a job that runs too long. Go back if a stuck merge stays unnoticed for hours.

## Where the idea came from

A count of what the lead agents' steps were for.

## Commits or pull requests

Commit `3e86555649`; [the count](../../experiments/2026-12-22-where-the-agents-cost-goes.md).
