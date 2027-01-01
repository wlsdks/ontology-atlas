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
Reference pictures of the old layout decide whether the new one is the same.

A layout leaves two cores free and takes up to 16 threads, from 6 before 2027-01-01. While the
folder is still being read it keeps to 6 (`threads_for` in `vault-screens`).

## What it saved

In Rust on 6 threads, 20,000 concepts took 430 to 480 ms. Before: 5,981 ms of processor time and
about 12 s until the map rested.

On an 18-core Mac with 20,000 files (11,081 concepts), "Arrange again" went from 408 to 241 ms
(medians, 24 layouts each) and the slow frames beside it from 366 to 208 ms. In 20 opens each, the
whole map was drawn at 2,688 ms, from 2,858, with as many slow frames: 1,485 and 1,493 ms.

## What we compared it with

Keeping slices in the page saves nothing. With 16 threads also while reading, the first part of the
folder was drawn just before the whole, in 6 of 6 opens against none, so the map appeared and
dropped frames twice. Skipping pairs that had not moved was three times slower.

## What it can miss, and when to go back

In 11 of 40 opens the whole map was laid out before the page knew that reading had ended, so it
stayed at 6 threads. Other Macs were not measured. When the layout's rules change, record the
reference pictures again on purpose.

## Where the idea came from

[ForceAtlas2](https://doi.org/10.1371/journal.pone.0098679), a published method; the code is our
own.

## Commits or pull requests

`8a773406b3` and `6f576a0953`, figures in `docs/specs/2026-11-29-app-logic-in-rust.md`; for the
threads `6a837ff33d`, `2370e3c232` and `b3f6d5bafb`, which holds the figures.
