---
title: "All tests run in one time zone, like the CI machines"
doc_type: improvement
status: current
area: process
date: 2026-12-15
result: "a fault that only CI could see now shows on the own machine"
---

# All tests run in one time zone, like the CI machines

## The problem

A test built a moment in the machine's time zone and printed it in another. It passed on the
writer's Mac and failed twice in CI, whose machines run in UTC. The local check could not see the
fault: worker threads take the time zone of the process that started them, whatever a test sets.

## What we did

`vitest.config.ts` sets the time zone to UTC before any worker starts. Local runs, the check before
a push and CI now print times alike.

## What it saved

The old version of the test fails on the Mac with the same message as in CI. 18,431 tests pass in
three zones. A full run took 76 s in place of 74 (2026-12-15).

## What we compared it with

No comparison was recorded. Setting the zone inside a test does not work here, because the worker
threads ignore it.

## What it can miss, and when to go back

A fault that shows only in a zone far from UTC. Two tests about local days set their own zone in a
process of their own.

## Where the idea came from

Our own failure in run 49267874035.

## Commits or pull requests

Commit `0bb387cad8`.
