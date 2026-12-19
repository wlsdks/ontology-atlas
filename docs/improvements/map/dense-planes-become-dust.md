---
title: "A plane too full to read was drawn as dust"
doc_type: improvement
status: historical
area: map
date: 2026-10-01
result: "10,000 concepts in 3D: from 15 to 91 frames a second"
---

# A plane too full to read was drawn as dust

## The problem

In the 3D tree view, thousands of lines made a solid grey curtain. At 10,000 concepts a frame took
58.7 ms, which is 15 frames a second, and nothing could be read.

## What we did

When the discs of a plane stood closer than they are wide, the plane changed into dust: one small
point per concept at its own place. The lines of a domain became one soft sheet. Pointing at it drew
that one domain in full. Every state a concept can have kept its own mark, also as dust.

## What it saved

At 10,000 concepts and at rest, 58.7 ms a frame before and 10.3 ms after; 46,809 drawing calls a
frame before, 1,031 after (2026-10-01, M2 Max, Chromium).

## What we compared it with

No comparison was recorded. Drawing the same lines faster would still have shown a grey area.

## What it can miss, and when to go back

The 3D tree view was retired on 2026-12-17, and this went with it. The lesson stayed: when marks are
closer than their size, draw something else in place of more marks.

## Where the idea came from

Level of detail, a common idea in maps and games.

## Commits or pull requests

Pull request 2220; commit `9df7604e79`, and `a05cf88563` for the retirement.
