---
title: "The Windows tests no longer build a program nothing starts"
doc_type: improvement
status: current
area: process
date: 2026-12-24
result: "34 s (median) less on each of three machines; expected, not yet measured on whole runs"
---

# The Windows tests no longer build a program nothing starts

## The problem

The app's build refuses to start while the MCP program it ships with is missing. So each of the three
Windows test machines first built that program, in its debug form. No test starts it: the tests of the
MCP server start the one Cargo builds for them. The step took 34 s, and 40 s in the slowest tenth.

## What we did

An empty file stands in for the program, as the Linux and macOS jobs already had it
(`.github/workflows/windows-beta-check.yml`). The build script lost its debug form, which nothing else
used.

## What it saved

Before: 34 s at the median of 243 machines in 81 green runs, 21 to 23 December 2026. After: the step
takes no time. Its work does not move into the test build. On one machine (run 51481479298) the step
compiled 22 of our crates, and with the empty file only two small ones, `iso-time` and
`analysis-archive-format`, were added to the test build; the other 20 were compiled again either way,
because the tests ask for other features. On three machines (run 51488982137) the test build of every
crate took 257, 286 and 285 s after the step and 255, 287 and 286 s without it. Whole runs before and
after are not measured yet.

## What we compared it with

Building the program after the tests' own build, which would still compile those crates twice.

## What it can miss, and when to go back

The debug program was also the only build of the MCP server on these machines without the tests'
switches. The job that compares it with the recorded answers still builds it so on Windows whenever one
of its crates changes. Go back if a test ever needs the placed program.

## Where the idea came from

Our own macOS and Linux jobs.

## Commits or pull requests

The commit that adds this file; the baseline is every green run of the workflow that tested on all three
machines in those days.
