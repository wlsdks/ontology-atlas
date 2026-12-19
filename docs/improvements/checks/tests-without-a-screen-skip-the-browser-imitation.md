---
title: "Tests that need no screen run without an imitation of a browser"
doc_type: improvement
status: current
area: process
date: 2026-12-11
result: "1,017 test files went from 108.4 s to 33.9 s"
---

# Tests that need no screen run without an imitation of a browser

## The problem

Every unit test in `src` first built an imitation of a browser page (jsdom) and loaded its setup
file. Most of them test plain functions and never touch a page.

## What we did

We ran all 1,191 candidate files in plain Node. 171 failed, and only because they missed a window, a
document, storage or a canvas; three more say in the file that they need the imitation. Those 174
stay where they were, in one sorted list in `vitest.config.ts`. All others moved to a project called
`unit-node`. A check holds that no test file runs twice or not at all.

## What it saved

The 1,017 files that moved, six workers, one machine (2026-12-11): 108.4 s of waiting before, 33.9 s
after. Added up over the files, 545.7 s before and 109.7 s after.

## What we compared it with

The commit names no alternative. Choosing files by name alone would have missed the ones that need a
page without saying so, which is why the list came from running them.

## What it can miss, and when to go back

A test that behaves differently in a real browser. It was no better covered by the imitation;
browser specs are for that. A new test that needs a page fails at once and is added to the list.

## Where the idea came from

Our own measurement with [Vitest](https://github.com/vitest-dev/vitest), MIT.

## Commits or pull requests

Commits `b04e1c39b4` and `8b5a2f8bc8`.
