---
title: "The code style check reads only files that changed"
doc_type: improvement
status: current
area: process
date: 2026-11-18
result: "a repeated run went from 68 to 76 s to 1.2 to 1.3 s"
---

# The code style check reads only files that changed

## The problem

`pnpm lint` read all 4,337 files on every run, so a second run cost as much as the first. A profile
showed that no single rule or file was slow. The same work was done again.

## What we did

ESLint's own cache, switched on in `package.json`. It lives in `node_modules`, one per worktree, and
forgets everything when the rules or the tool change. CI starts without it and reads every file.

## What it saved

Three runs each (2026-11-18). A first run stayed about the same: 68 to 76 s before, 61 to 77 s
after. A repeated run went from 68 to 76 s to 1.2 to 1.3 s, and its largest memory from 1.6 to 0.37
GB.

## What we compared it with

Running the check on several threads, measured and left out: 25 to 39 s, but 155 s of processor time
and 6 to 7 GB of memory.

## What it can miss, and when to go back

A rule that needs to know other files could keep an old answer for a file that did not change. We
planted an unused variable in a kept file and the next run caught it. CI is the second reading.

## Where the idea came from

[ESLint](https://eslint.org/docs/latest/use/command-line-interface#caching), MIT.

## Commits or pull requests

Commit `f35436e09d`.
