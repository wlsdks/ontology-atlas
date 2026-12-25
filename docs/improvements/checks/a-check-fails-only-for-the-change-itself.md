---
title: "A check fails only for the change itself"
doc_type: improvement
status: current
area: process
date: 2026-12-24
result: "expected: the 12 red runs these two rules caused in 4.5 days no longer happen; not measured yet"
---

# A check fails only for the change itself

## The problem

From 19 to 23 December 2026, 43 CI runs of our main workflow failed. Six failed because another
company had published a new version of an agent adapter: our list of adapters no longer matched
theirs. The pull requests had changed other code, and one was refused four times. Six more failed on
a rule about experiment posts. It said that a follow-up must link a newer post, and compared file
names. Two posts of one day were ordered by the alphabet, so a correct link was refused.

## What we did

The adapter list is compared with the outside one with the hourly checks of `main` and before a release, as
before. A pull request asks only when it changes the list or its generator. The rule about posts
compares dates and still refuses a link to an older post or to the post itself. The code is in
`scripts/lib/check-rules/desktop.mjs` and `scripts/lib/records/experiment-posts.mjs`.

## What it saved

Not measured yet. Expected: 12 red runs in 4.5 days, each of which cost a full CI run and a second
look.

## What we compared it with

Rerunning such runs, which does not help while the outside version stays newer. Removing the
adapter check, which would let a release ship an old adapter unseen.

## What it can miss, and when to go back

An old adapter list can sit on `main` until somebody refreshes it. Go back if a release is held up
by it more than once in a month.

## Where the idea came from

Our own reading of every red run in 4.5 days, after asking which checks are worth their cost.

## Commits or pull requests

The pull request that adds this file.
