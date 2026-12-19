---
title: "After a small edit the graph is repaired, not built again"
doc_type: improvement
status: current
area: mcp
date: 2026-12-13
result: "50,000 notes: from 650 to 900 ms of processor time to 220 to 280 ms"
---

# After a small edit the graph is repaired, not built again

## The problem

The first question after any edit built the whole graph again, for 50,000 notes 650 to 900 ms of
processor time, although one note had changed.

## What we did

If the changed notes keep their names and identity, the order of all notes stays the same. Then only
their links are read again and put into their places in the kept graph. Any other change still
builds everything. The full build was made faster too, by sharing it among the cores and sorting
only what needs it. The code is in `src-tauri/crates/ontology-graph/src/graph_recompiler.rs`.

## What it saved

After an edit of one note, 650 to 900 ms of processor time before, 220 to 280 ms after. A full build
waits 440 to 560 ms in place of 870 to 1,050 (2026-12-13, 50,000 notes, four cores).

## What we compared it with

Building it whole, which two weeks earlier we had measured at 490 ms and judged good enough. With a
fuller check the limit of 600 ms was passed, so the decision was turned around.

## What it can miss, and when to go back

A repaired graph that differs from a built one. A test makes random edits and compares both; ten
faults planted in the repair each failed it.

## Where the idea came from

Our own measurement.

## Commits or pull requests

Commits `090f806acc`, `4dab5c2e21`, `5b2099e53c`; the earlier judgement is in `aa2f572848`.
