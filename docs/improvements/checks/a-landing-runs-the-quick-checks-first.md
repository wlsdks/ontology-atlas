---
title: "A landing runs the quick checks before it spends CI"
doc_type: improvement
status: current
area: process
date: 2026-12-22
result: "a fault that held a train for a median 15.6 minutes is refused in under a minute"
---

# A landing runs the quick checks before it spends CI

## The problem

From 19 to 22 December 2026, 14 of 28 red CI runs held a failed step that takes less than 30 seconds.
In seven of them it was the check for unused code. When such a pull request rode in a train with
others, a median 15.6 minutes of CI and waiting was thrown away for all of them.

## What we did

`pnpm pr:land` and `pnpm pr:ci` first merge the pull request with today's `main` in a temporary copy
and run the checks that take seconds there. A failure refuses that pull request alone, before it
joins the queue. Only a check that fails twice there and passes on `main` refuses; anything else is
left to CI. The code is in `scripts/lib/landing/pr-land/fast-checks.mjs`.

On 24 December we added the checks that only read files: records, documents, languages, colours and
messages. The first version ran only the check for unused code and Node's own tests. Of the 13 red
`Types · Lint · Docs` jobs in the day and a half before the change, 8 were one of these file
checks, each under a second long, and every one had cost a full CI run.

## What it saved

Replaying one failed train (#4845) refused it in 46 s. A clean change with 28 checks took 20 s. With the file checks, replays of three
real failures were each refused in 24 to 43 s, and a clean change with 55 checks passed in 38 s. How
many trains it saves is not measured yet; `pnpm waste:scan` counts red CI runs each week.

## What we compared it with

Asking each agent to run the checks before it lands. The rule existed and half the red runs still
came from it.

## What it can miss, and when to go back

Two pull requests that are each fine and fail together, a push made after joining the queue, and
faults only another system shows. Go back if, over 20 landings, it refuses a pull request that CI
would have passed, or if red CI runs do not fall.

## Where the idea came from

Our own count of four days of red runs.

## Commits or pull requests

Commit `d01b93981c`.
