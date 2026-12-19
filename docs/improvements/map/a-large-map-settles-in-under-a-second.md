---
title: "A large map settles in well under a second"
doc_type: improvement
status: current
area: map
date: 2026-12-16
result: "20,000 concepts: from about 12 s to 430 to 480 ms of layout"
---

# A large map settles in well under a second

## The problem

At 20,000 files the map moved for about 12 seconds after the folder opened. The layout ran in the
page between drawn frames, 6 s of processor time cut into slices of 8 ms.

## What we did

The layout moved to Rust, in the crate `map-layout`. Each domain's concepts form a group that does
not depend on the others, so groups are laid out on several threads and put back in a fixed order.
The result is the same bytes on 1 or 6 threads, and a test holds that. The page only draws.
Reference pictures recorded from the old layout decide whether the new one is the same.

## What it saved

20,000 concepts are laid out in 430 to 480 ms and 2,000 in 17 to 27 ms. Before: 5,981 ms of
processor time at 20,000, and about 12 s until the map rested.

## What we compared it with

Keeping slices in the page: every figure above stays. Four further ideas were measured and dropped,
among them skipping pairs that had not moved, which was three times slower because most of them do
move.

## What it can miss, and when to go back

The target of 1.5 s of processor time at 20,000 concepts is still missed. When the rules of the
layout change, the reference pictures must be recorded on purpose.

## Where the idea came from

[ForceAtlas2](https://doi.org/10.1371/journal.pone.0098679), a published method; the code is our
own.

## Commits or pull requests

Commits `8a773406b3` and `6f576a0953`; the figures are in
`docs/specs/2026-11-29-app-logic-in-rust.md`.
