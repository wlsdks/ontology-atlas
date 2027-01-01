---
title: "A large map settles in well under a second"
doc_type: improvement
status: current
area: map
date: 2027-01-01
result: "20,000 files: from about 12 s to 241 ms for a whole map's layout on 18 cores"
---

# A large map settles in well under a second

## The problem

At 20,000 files the map moved for about 12 seconds after the folder opened. The layout ran in the
page between drawn frames, 6 s of processor time cut into slices of 8 ms.

## What we did

The layout moved to Rust, in the crate `map-layout`. Each domain's concepts form a group that does
not depend on the others, so groups are laid out on several threads and put back in a fixed order.
The result is the same bytes on 1 or 16 threads, and a test holds that. The page only draws.
Reference pictures recorded from the old layout decide whether the new one is the same.

A layout leaves two cores free and takes up to 16 threads, from 6 before 2027-01-01. While the
folder is still being read it keeps to 6 (`threads_for` in `vault-screens`).

## What it saved

20,000 concepts are laid out in 430 to 480 ms and 2,000 in 17 to 27 ms. Before: 5,981 ms of
processor time at 20,000, and about 12 s until the map rested. Those figures are at 6 threads.

On an 18-core Mac with 20,000 files (11,081 concepts), "Arrange again" went from 408 to 241 ms
(medians, 24 layouts each) and the slow frames beside it from 366 to 208 ms. Opening the folder
did not change: 1,493 and 1,485 ms of slow frames (20 opens each).

## What we compared it with

Keeping slices in the page: every figure above stays. Sixteen threads also while reading: the first
part of the folder was drawn just before the whole, in 6 of 6 opens against none, so the map
appeared and dropped frames twice. Four further ideas were measured and dropped,
among them skipping pairs that had not moved, which was three times slower because most of them do
move.

## What it can miss, and when to go back

Most opens lay the whole map out before the page knows that reading ended, so they stay at 6
threads. Other Macs were not measured. The target of 1.5 s of processor time at 20,000 concepts is still missed. When the rules of the
layout change, the reference pictures must be recorded on purpose.

## Where the idea came from

[ForceAtlas2](https://doi.org/10.1371/journal.pone.0098679), a published method; the code is our
own.

## Commits or pull requests

Commits `8a773406b3` and `6f576a0953`, with figures in
`docs/specs/2026-11-29-app-logic-in-rust.md`; `6a837ff33d` and `2370e3c232` for the threads, with
figures in the commit that updated this file.
