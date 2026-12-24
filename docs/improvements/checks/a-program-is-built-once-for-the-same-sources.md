---
title: "A pull request builds a helper program only when it changes one"
doc_type: improvement
status: current
area: process
date: 2026-12-24
result: "expected, from replaying 301 past runs: test jobs wait 10.6 h instead of 14.8 h; not measured in CI yet"
---

# A pull request builds a helper program only when it changes one

## The problem

The unit tests start two Rust programs: one lays out the map, one is the MCP server. One CI job builds
each, and the test jobs wait. From 19 to 23 December 2026, 110 of 301 pull request runs built the
layout program, 166 s each (median), and the test jobs waited 14.8 hours. No stored program had been
deleted, so space was not the cause. They were not found, for two reasons, both shown by the replay below. The name they are stored under changed with things that
never reach the program, such as the app's version. And only `main` stored programs, so a pull request
that did change one built it again on every run.

With many pull requests open at once, each built the same program for itself.

## What we did

- The name now covers only what reaches the program: its own code, the outside libraries it links, the
  build settings and the compiler (`scripts/ci/program-inputs.mjs`).
- A pull request keeps the program it built for its own later runs. No other pull request, and never
  `main`, can read it.
- A program of other sources is refused before a test can use it.

## What it saved

Replayed, not measured in CI since the change. The new names, worked out over those 301 past runs, give
75 builds of the layout program (before: 110), 78 of the MCP server (113) and 10.6 hours of waiting
(14.8). It acts on the cause: the name no longer changes with what never reaches the program. 39 runs finish sooner, by 130 s (median).

## What we compared it with

- Storing compiled libraries: the build took 91.5 s with them and 95.9 s without (one run each, Mac).
- Running the tests that need a program in one job: they are about 42 % of the test time.

## What it can miss, and when to go back

A run within about three minutes of a merge that changes a program still builds it. Go back if a test
ever ran against a program of other sources.

## Where the idea came from

[GitHub's rules on which run may read a stored file](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching).

## Commits or pull requests

Pull request #5033, merged on 2026-12-24; commit `6200389d6e`.
