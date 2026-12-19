---
title: "A year of changes is sorted into groups through a list of paths"
doc_type: improvement
status: current
area: git
date: 2026-11-29
result: "from 3.7 s to 17 ms"
---

# A year of changes is sorted into groups through a list of paths

## The problem

A screen explains which abilities a year of commits changed. It compared every changed file with
every path of every ability, and cleaned up both texts in the innermost step.

## What we did

Each path is cleaned up once and put into a table from path to ability. A changed file then looks up
itself and the folders above it. It is in `src/views/change-briefing/model/briefing-model.ts`.

## What it saved

5,000 changed files, 2,000 abilities with five paths each: 3.7 s before, 17 ms after (2026-11-29).

## What we compared it with

The test does not use a limit in milliseconds, which would depend on the machine. It makes the input
eight times larger and fails when the time grows more than 24 times. The old way grew 62 times, the
new one 13.

## What it can miss, and when to go back

A rule for matching paths that needs more than the path and its folders would not fit the table.

## Where the idea came from

A common technique: look up instead of compare.

## Commits or pull requests

Commit `ff6f081e07`.
