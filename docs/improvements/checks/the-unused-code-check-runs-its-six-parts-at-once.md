---
title: "The unused-code check runs its six parts at once"
doc_type: improvement
status: current
area: process
date: 2026-12-25
result: "`pnpm knip` takes 9.5 s in place of 22 to 39 on a busy Mac, for the same processor time and the same 94 findings"
---

# The unused-code check runs its six parts at once

## The problem

`pnpm knip` looks for code nobody uses in three places, the page, the scripts and the MCP tools, and in
each once from the product and once from its tests. These are six runs of one tool that share nothing, and
each waited for the one before. The check counts as a quick one, so everything after it waited as well:
59 local runs spent 26 minutes on it.

## What we did

All six start together, each with its own settings and report. A failure in one no longer hides the others.

## What it saved

Two pairs, one after the other, on 25 December 2026 (18 cores, load 29 to 40):

| | One at a time | At once |
|---|---|---|
| First pair | 39.3 s | 9.5 s |
| Second pair | 21.9 s | 9.6 s |
| Processor time | 26 s | 26 s |

Both ways looked at the same number of files in each part and found the same 94 entries.

## What we compared it with

Knip's own `--cache`. Not needed at 9.5 s, and a cache can be wrong.

## What it can miss, and when to go back

Six processes use more memory for ten seconds. Go back to fewer at once if a small machine runs out.

## Where the idea came from

The parts of one recorded run, longest first.

## Commits or pull requests

The commit that added this file.
