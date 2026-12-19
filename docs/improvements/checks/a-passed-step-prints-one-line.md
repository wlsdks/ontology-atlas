---
title: "A passed check prints one line, a failed one its cause"
doc_type: improvement
status: current
area: process
date: 2026-12-19
result: "a run that printed 1.3 MB prints 3.6 KB when one step fails"
---

# A passed check prints one line, a failed one its cause

## The problem

One whole local run printed 1.3 MB. A reader, person or agent, searched it for the one line that
mattered. An agent also pays for every line again on each later turn.

## What we did

`scripts/lib/ci/step-output.mjs` keeps each step's whole output in a file. A passed step prints one
line. A failed step prints from the place where its runner names the failures, at most 101 lines,
and the path of the file. Tests that passed only on a retry are still named. `ATLAS_FULL_OUTPUT=1`
prints everything as it comes.

## What it saved

A planted failure among six steps: 3.6 KB for the whole run (2026-12-19).

## What we compared it with

Each runner's own quiet mode, refused: seven runners have seven of them, and the whole output would
be lost.

## What it can miss, and when to go back

A warning in a step that passed. The lint and type checks already fail on warnings. If somebody has
to open the file for most failures, the cut starts at the wrong place.

## Where the idea came from

Spotify, [feedback loops for background coding
agents](https://engineering.atspotify.com/2025/12/feedback-loops-background-coding-agents-part-3).

## Commits or pull requests

Commit `092e68b6c4`; `docs/specs/2026-12-19-fast-verification.md`, revision of 2026-12-19.
