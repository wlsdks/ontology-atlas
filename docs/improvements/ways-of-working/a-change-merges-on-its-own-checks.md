---
title: "A pull request merges on its own checks when nothing it touches has moved"
doc_type: improvement
status: current
area: process
date: 2026-12-11
result: "half of them merge within 0.4 minutes after CI; in the queue it was 17"
---

# A pull request merges on its own checks when nothing it touches has moved

## The problem

A pull request was tested once by itself and once more together with the newest main. The ten
landings before the first change took 11.7 minutes in the middle, 11.2 of them in the second run,
and nine carried a single pull request.

## What we did

First (2026-11-18) a pull request that touches no file others had changed merges on its own run.
Then (2026-12-11) one that is behind main may do the same, if a trial merge passes the tests that
reach both sides, as the imports show them. Since 2026-12-19 it also passes every contract test (a
guard of a rule over the whole repository), because imports do not show which files those read.
Otherwise the queue is used as before. The code is in `scripts/lib/landing/pr-land/direct-merge.mjs`.

## What it saved

Over three days, merges by the direct way took 0.4 minutes after CI in the middle; by the queue 17,
and 97 for the slowest tenth.

## What we compared it with

Testing every pull request again with the newest main, which is the safest way and the state before.

## What it can miss, and when to go back

Two changes that touch different files and still do not fit, in a way no contract and no shared test
shows. The
whole browser suite before a release is the net behind it. Return to the queue if main breaks this
way more than rarely.

## Where the idea came from

Merge queues solve the same problem by testing in order; ours stays for the remaining cases.

## Commits or pull requests

Commits `a5dd2af98f` and `252ce8e6cd`.
