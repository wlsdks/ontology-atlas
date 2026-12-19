---
title: "Nothing moves behind the picture shown at the start"
doc_type: improvement
status: current
area: desktop
date: 2026-12-14
result: "peak from 581 to 853 MB to under 600 MB"
---

# Nothing moves behind the picture shown at the start

## The problem

Opening a folder of 2,000 files needed 581 to 853 MB at its highest, over our limit of 600. A folder
with 40 files needed nearly as much, so the data was not the reason. Behind the picture that covers
the window at the start, panels were already sliding and fading. The engine kept a layer as large as
the window for each of them, and nobody could see it.

## What we did

While the start picture is up, movements are off and animations stand at their end. A box that will
certainly appear takes its height at once. `src/app/providers/ColdStartCover.tsx` sets this. On the
same day a fade between two lists of the Library was removed, because it made three more layers as
large as the pane.

## What it saved

The fade alone took 624 to 682 MB with it and 568 to 600 MB without (2026-12-14, 2,000 files). For
the start, the change record says the peak now stays under 600 MB.

## What we compared it with

A folder of 40 files against one of 2,000. Both needed nearly the same, so reading less data would
not have helped.

## What it can miss, and when to go back

A new movement at the start. `pnpm perf:app-open` reports how much of the peak comes from opening
and how much from the Library.

## Where the idea came from

Our own comparison of a small and a large folder.

## Commits or pull requests

Commits `0440923db3` and `d0144a8e86`.
