---
title: "Names on an opened map look only at what is near them"
doc_type: improvement
status: current
area: map
date: 2026-11-21
result: "a star with 2,144 marks: from 9.1 to 35.9 ms a frame to 5.0 to 6.2 ms"
---

# Names on an opened map look only at what is near them

## The problem

A name may stand only where it covers nothing. With a large star open, each name was tested against
every mark and every other name in each frame. A star of 160 capabilities and 1,984 elements took up
to 35.9 ms a frame, where a smooth picture allows 16.7, and left up to 39 MB a frame to collect.

## What we did

The frame first files every mark into a grid of cells 32 pixels wide. A name then asks only the
cells it would cover and stops at the first thing it meets. When the map is only moved, the names
keep the places the last frame gave them. It is in `src/widgets/ontology-map/flat-graph/frame.ts`.

## What it saved

5.0 to 6.2 ms a frame at rest and 2.6 to 3.0 MB. While the star opens, 9.5 to 24 ms in place of 34
to 60 (2026-11-21).

## What we compared it with

Measuring against a fixed number of milliseconds. The test compares with a small star on the same
machine: at most 5 times the work for 4.1 times the marks. The old code took 9.9 times.

## What it can miss, and when to go back

While the star opens, a frame can still take 24 ms.

## Where the idea came from

A grid for finding neighbours is a common method. We had used it for pushing discs apart in July,
where 5,000 concepts went from 20.9 to 3.66 s with the same result to the byte.

## Commits or pull requests

Commits `130fb04fa1` and, for July, `6afb0ac9aa`.
