---
title: "A change that only edits comments runs no tests"
doc_type: improvement
status: current
area: process
date: 2026-10-09
result: "one branch's check went from 7,284 s to 193 s"
---

# A change that only edits comments runs no tests

## The problem

In two weeks of runs, 58 % of the time of focused checks was browser tests. One run spent two hours
on browser specs whose only change was a removed comment.

## What we did

Before choosing tests, the planner removes comments and formatting from the old and the new version
of a file with TypeScript's own printer. If nothing is left of the difference, the file selects no
tests, neither its own nor those of files that use it. Checks of text, such as the language check,
still read it. A file that cannot be read as code runs its tests. The rule is part of `pnpm
checks:changed`.

## What it saved

A check over one whole branch went from 7,284 s to 193 s. The largest step left was a full style
check of 66 s, caused by one comment in a settings file; the next commit removed that too
(2026-10-09).

## What we compared it with

Removing comments with a simple pattern. A text that only looks like a comment would then be taken
for one.

## What it can miss, and when to go back

A comment that a tool reads as an instruction. The checks that read such comments still run.

## Where the idea came from

Our own count of where the time went.

## Commits or pull requests

Commits `3a7044e679` and `4dcfecd112`.
