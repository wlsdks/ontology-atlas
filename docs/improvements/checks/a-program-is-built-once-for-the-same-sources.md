---
title: "A pull request builds a helper program only when it changes one"
doc_type: improvement
status: current
area: process
date: 2026-12-24
result: "expected: unit test jobs wait 10.6 h instead of 14.8 h over the same 301 runs; not measured yet"
---

# A pull request builds a helper program only when it changes one

## The problem

The unit tests start two Rust programs: one lays out the map, one is the MCP server. One CI job builds
each, and the test jobs wait. From 19 to 23 December 2026, 110 of 301 pull request runs built the
layout program, 166 s each (median), and the test jobs waited 14.8 hours. No stored program had been
deleted. They were not found, for two reasons. The name they are stored under changed with things that
never reach the program, such as the app's version. And only `main` stored programs, so a pull request
that did change one built it again on every run.

## What we did

- The name now covers only what reaches the program: its own code, the outside libraries it links, the
  build settings and the compiler (`scripts/ci/program-inputs.mjs`).
- A pull request keeps the program it built for its own later runs. No other pull request, and never
  `main`, can read it.
- A program of other sources is refused before a test can use it.

## What it saved

Expected, from replaying those 301 runs: 75 builds instead of 110. Of the 216 runs that change nothing
in the layout program, 5 build it instead of 25. 39 runs finish sooner, by 130 s (median).

## What we compared it with

- Storing compiled libraries: the build took 91.5 s with them and 95.9 s without (one run each, Mac).
- Running the tests that need a program in one job: they are 253 of 1,962 files but about 42 % of the
  test time, in every job.

## What it can miss, and when to go back

A run within about three minutes of a merge that changes a program still builds it. Go back if a test
ever ran against a program of other sources.

## Where the idea came from

[GitHub's rules on which run may read a stored file](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching).

## Commits or pull requests

The commit that adds this file.
