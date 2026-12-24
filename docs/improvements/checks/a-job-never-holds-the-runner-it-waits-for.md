---
title: "A CI job never holds the runner that the job it waits for needs"
doc_type: improvement
status: current
area: process
date: 2026-12-24
result: "expected: no failed waits and 7 runner hours a day given back, for about 20 s more on a calm run"
---

# A CI job never holds the runner that the job it waits for needs

## The problem

Two CI jobs each build a program that six test jobs start. Since 14 December 2026 the test jobs
started at once, installed, and then asked GitHub every five seconds whether the program was there.
That saved 17 s on most runs and about 60 s when Rust code changed.

Each waiting job kept a machine. When many runs came together, the waiting jobs held the machines that
the building jobs were queued for. On 24 December a job that needs 14 s waited 23 minutes for a
machine, and four test jobs gave up after ten.

From 21 to 24 December, over 341 runs:

| | Half of the runs, at most | 9 of 10, at most | Longest |
|---|---|---|---|
| Building job in the queue, map layout | 8 s | 196 s | 23 min |
| Building job in the queue, MCP server | 8 s | 293 s | 22 min |

The test jobs held machines for 28.9 hours while they waited. Six jobs in two runs failed that way.

On the last day alone, 23 December 20:48 to 24 December 08:10 UTC, all CI held machines for 159 hours,
18 of them only for this waiting. For 239 of those 684 minutes 18 or more jobs ran at once, so jobs
queued.

## What we did

The test jobs start after the building jobs, by GitHub's own `needs`, as they did before 14 December.
The script that asked every five seconds is gone, with the extra permission and time limits it needed.
A contract test refuses a job that takes a program without needing the job that builds it.

## What it saved

Expected, from replaying those 341 runs with a given number of machines. Not measured on real runs yet.

| Whole run | Before | After |
|---|---|---|
| No queue, half of the runs | 300 s | 322 s |
| 6 machines, 9 of 10 runs | 717 s | 666 s |
| 6 machines, 99 of 100 runs | 1,463 s | 1,345 s |

A run that builds a program loses the most: 46 s when nothing queues.

## What we compared it with

- Each test job builds the program itself: a build takes about 80 s for one program and 160 s for the
  other, 116 of 255 active runs needed one, and up to six jobs would each repeat it.
- The planning job hands over a stored program, so the building jobs run only when needed: 5 s faster
  than this for half of the runs, for a second path to every program.

## What it can miss, and when to go back

The replay knows only the Checks runs, not the other workflows that use the same machines. Go back to
starting early only if the waiting can happen without holding a machine.

## Where the idea came from

A failed run of pull request #5056, and
[GitHub's `needs`](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#jobsjob_idneeds).

## Commits or pull requests

The commit "start the lanes after the programs they take, not beside them", first proposed in pull request #5082.
