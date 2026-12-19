---
title: "Two sessions learn early that they change the same file"
doc_type: improvement
status: current
area: process
date: 2026-12-12
result: "not measured after; 12 of 63 changed files were shared on one day"
---

# Two sessions learn early that they change the same file

## The problem

Several sessions work on one computer, each in its own copy of the repository. Two learned that they
had changed the same files only when the second could not merge. On one day 12 of the 63 changed
files in five copies were shared.

## What we did

Each local run of `pnpm checks:changed` names the other copies that change one of the same files,
saved or not. It only reads Git, stores nothing and stops nobody. The code is in
`scripts/lib/landing/worktree-overlap.mjs`.

## What it saved

It takes 0.6 s over seven copies. How many conflicts it has prevented was not counted.

## What we compared it with

An existing command that compares open pull requests. It sees nothing before the first push, and
nobody ran it.

## What it can miss, and when to go back

Two changes in different files that still do not fit together. And a warning that nobody follows up:
it says who, and the sessions must talk to each other.

## Where the idea came from

Our own count of one day.

## Commits or pull requests

Commit `eaa672c91d`.
