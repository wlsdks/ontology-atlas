---
title: "An agent adds more to the map for less money"
doc_type: improvement
status: current
area: agents
date: 2026-11-24
result: "from $0.117 to $0.081 for each ability added"
---

# An agent adds more to the map for less money

## The problem

A request to add the next part of a code base cost about two dollars. Each large answer stays in the
conversation and is read again at every later step. Two surveys and one full report, received in the
first steps, were read again about twenty times, though the agent used only a few lines.

## What we did

The list of what is missing now carries those few lines itself, so the agent opens no survey. The
request asks it to read several files in one step and to write once at the end. Then we raised the
number of files for each request from 12 to 18.

## What it saved

Four requests each way on the same map of a Java project, with Claude Opus (2026-11-24): $8.43, then
$5.92 in total; 78, then 47 steps; 7.04, then 2.64 million tokens read again. With 18 files in place
of 12, $0.138, then $0.108 for each ability.

## What we compared it with

24 files in one request, refused: only 62 % of the new entries named the lines they came from, and
we ask for 80 %.

## What it can miss, and when to go back

Four requests are few, and the two comparisons were made on different runs, so their prices cannot
be added up. Cost says nothing about truth; we also counted how many entries named their source.

## Where the idea came from

Our own field trial.

## Commits or pull requests

Commits `cceee9bd5a` and `485c221200`.
