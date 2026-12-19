---
title: "Saving a note in a folder without domains no longer stalls the map"
doc_type: improvement
status: current
area: map
date: 2026-12-19
result: "20,000 files: from 0.5 to 1.1 s a save to about 80 to 125 ms"
---

# Saving a note in a folder without domains no longer stalls the map

## The problem

A folder whose notes name no domain shows most concepts folded behind small chips. At 20,000 files,
the step that parts the folded concepts ran all its sixty rounds without an end: about 100,000 pairs
still overlapped each round. The map took that long on first open and on every save, and the chips
still opened onto each other.

## What we did

Concepts push each other apart only where there is room to be pushed into. Where there is none, each
concept that stands on another takes the nearest free place close to its group, chip by chip. The
code is in `src-tauri/crates/map-layout/src/radial/`.

## What it saved

0.5 to 1.1 s at each save before, about 80 to 125 ms after, on an M-series Mac at 20,000 files
(2026-12-19). One chip opens clear at every size we measured.

## What we compared it with

More rounds of pushing. The farthest move stayed near 64 units however often it ran.

## What it can miss, and when to go back

Two chips of a very large folder may still lie over each other: more concepts fold there than fit
near their parents. A review also found a layout whose memory grew with the square of one part, and
that was bounded on the same day.

## Where the idea came from

Our own count of overlapping pairs per round.

## Commits or pull requests

Commits `5be89da208`, `e95619292b` and `af6dd47a9a`; `docs/specs/2026-11-29-app-logic-in-rust.md`.
