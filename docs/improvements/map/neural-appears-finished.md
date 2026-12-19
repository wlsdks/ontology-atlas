---
title: "The Neural view appears finished"
doc_type: improvement
status: current
area: map
date: 2026-12-19
result: "11,081 concepts: from 54 to 56 s to 288 and 332 ms"
---

# The Neural view appears finished

## The problem

Neural showed its cloud while it was still moving into place. With 20,000 files and all 11,081
concepts shown this took nearly a minute, and the page was busy the whole time.

## What we did

The cloud is now computed in Rust before it is shown, in `src-tauri/crates/map-layout/src/neural/`.
Concepts push each other away, and a tree of cells stands in for far groups so that not every pair
is compared. The cells lie in memory in the order the push reads them, so reading is one walk
forward. Threads work on separate groups and the result is the same for any number of them.

## What it saved

On an M-series Mac (2026-12-19): 54 to 56 s before, 288 and 332 ms after. At 1,109 concepts 1.2 to
1.4 s before and about 0.1 s after. The order in memory alone took the layout from 190 to 164 ms.

## What we compared it with

The same computation in the page, in slices between frames, which was the state before.

## What it can miss, and when to go back

The target was 300 ms, and one of two runs misses it. The largest difference from the old picture is
1.3e-4 of a radius of 224. Dragging still costs whole frames of 12 to 15 ms at this size.

## Where the idea came from

The tree is the Barnes-Hut method (Nature, 1986); the code is our own.

## Commits or pull requests

Commits `8da4896554` and `d64569aad0`; `docs/specs/2026-11-29-app-logic-in-rust.md`; pull request
4685.
