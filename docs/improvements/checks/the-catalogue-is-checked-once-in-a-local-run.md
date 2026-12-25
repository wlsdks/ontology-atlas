---
title: "The catalogue is checked once in a local run"
doc_type: improvement
status: current
area: process
date: 2026-12-25
result: "a local run that checks the operation catalogue no longer repeats two of its parts, about 17 s in each of the 47 runs that did"
---

# The catalogue is checked once in a local run

## The problem

`pnpm catalogue:check` is one command for everything about the operation catalogue. Two of its parts, the
structure rules and the contract of the page's bridges, are also steps of their own in a local run. In 239
recorded runs, all 47 that had the three ran those two parts twice.

## What we did

The run asks for `pnpm catalogue:check -- --own` when it holds both parts already. The command by itself
still checks everything. The desktop check moved too: it takes 0.6 s and waited up to 27 s for a turn meant
for heavy work, so it now counts as a quick check.

## What it saved

About 17 s a run, calculated from the two parts' own times (7 and 9 s, and the start of each). The desktop
check waited 9.7 minutes in all in those runs.

## What we compared it with

Taking the two steps out of the run. They guard more than the catalogue and also run without it.

## What it can miss, and when to go back

Nothing that the run does not check elsewhere: `--own` is asked for only when both steps are in the same
run, and a test holds that. Go back if either step leaves the plan.

A second idea was built, measured and dropped: the Rust checks beside the others. Two pairs of runs of one
change took 4m42 and 4m10 one at a time, 3m46 and 4m41 side by side. That is no clear gain on a busy Mac
for some 250 more lines, so it was taken back.

## Where the idea came from

The parts of one recorded run, read for the same command twice.

## Commits or pull requests

The commit that added this file.
