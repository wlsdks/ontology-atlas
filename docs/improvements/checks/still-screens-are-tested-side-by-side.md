---
title: "Browser tests that read a screen at rest run side by side"
doc_type: improvement
status: current
area: process
date: 2026-12-19
result: "293 s of tests finish in 129 s on four workers"
---

# Browser tests that read a screen at rest run side by side

## The problem

Every browser spec that measures something ran alone, one after another, because some of them sample
animation frames and a second test would disturb them. Most of them sample no frame.

## What we did

We sorted the 64 measurement files. 22 of them read a screen at rest: a size, a colour, a position.
These run in their own Playwright project, `post-merge-untimed` in `playwright.config.ts`, on
several workers. The ones that sample time still run alone.

## What it saved

86 tests whose own times add up to 293 s finished in 129 s on four workers, all passing. One run on
2026-12-19, with other work on the machine.

## What we compared it with

Playwright's lock for one exclusive test. The version we use does not have it, and an upgrade is
separate work.

## What it can miss, and when to go back

A spec whose reading does depend on the load of the machine becomes unsteady. Move it back to the
list that runs alone. Never add a retry for it.

## Where the idea came from

Playwright, [Parallelism](https://playwright.dev/docs/test-parallel). Playwright is Apache-2.0.

## Commits or pull requests

Commit `1d807e93d6`; pull request 4685.
