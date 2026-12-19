---
title: "A check that stops answering is ended and named"
doc_type: improvement
status: current
area: process
date: 2026-12-19
result: "a hang met 2 times in 180,000 runs became 0 in 240,000"
---

# A check that stops answering is ended and named

## The problem

Three runs hung for 12 minutes, 33 minutes and over an hour. On macOS a program that gets its input
through Node's `spawnSync` can miss the end of that input. The program waits for more, and Node
waits for the program.

## What we did

Two things. `scripts/lib/spawn-with-input.mjs` gives the input as a file instead of through a pipe,
so there is no end to miss. And a step that prints nothing for five minutes (15 for a release build)
is ended together with everything it started, and the run says which step it was.

## What it saved

`spawnSync` hung 2 times in 180,000 runs with 9 KB of input; the helper 0 times in 240,000
(2026-12-19).

## What we compared it with

A time limit alone. It would end the hang and still lose the minutes before it.

## What it can miss, and when to go back

A step that is silent for a good reason. Such a step carries its own limit. If the hang returns
through the helper, the cause is another one.

## Where the idea came from

Our own reproduction of the hang; no outside source.

## Commits or pull requests

Commit `c7f8debc77`; `docs/specs/2026-12-19-fast-verification.md`.
