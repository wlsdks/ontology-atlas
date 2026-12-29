---
title: "After a failure only the failed jobs run again, and only if that can help"
doc_type: improvement
status: current
area: process
date: 2026-12-12
result: "5.4 of 11.3 minutes repeated, not all of them"
---

# After a failure only the failed jobs run again, and only if that can help

## The problem

Six of the last 20 failed runs later passed with no change to the code. Each had started again from
the beginning. Others had not failed at all: GitHub found no free machine and ended the job.

## What we did

A failed run repeats its failed jobs once on the same code. A job that never got a machine is
repeated up to twice and is never called a failure of the code. A run that failed at a style check
is not repeated: such a check gives the same answer every time.

Since 2026-12-29 a lost job is not repeated beside a check that ran and failed: GitHub repeats every
failed job of a run, so the failure ran again too, and its answer came up to 56 machine minutes later.
A job that failed only because the lost one gave it nothing to work with does not count as a failure.
The formatting of the files a macro lists is checked before a push, where it takes 0.3 seconds.

## What it saved

On the runs we could still read, the failed jobs were 5.4 of 11.3 minutes. 16 failed runs had later
merged unchanged; 11 of them had only lacked a machine. Each useless repeat of a style check had
held the queue for five to nine minutes (November and December 2026).

In the 1,000 runs of 2026-12-27 to 29, 9 repeated a job that had failed on its own, for 169 machine
minutes. That formatting was why 5 of 6 pull requests failed their Rust checks.

## What we compared it with

Repeating everything, the state before. Never repeating, which would send six of 20 changes back for
nothing.

## What it can miss, and when to go back

Two of those 9 repeats passed, so an unsteady test beside a lost machine is now a person's to start
again. A repeat hides an unsteady test. The list of unsteady tests with owners is the answer to that, see
its own file.

## Where the idea came from

GitHub offers to run only the failed jobs; the rules around it are ours.

## Commits or pull requests

Commits `ba1ec58269`, `f4bc62496a` and `2fe90cb22d`.
