---
title: "Dragging a concept works out its neighbours once, when it is grabbed"
doc_type: improvement
status: current
area: map
date: 2026-11-29
result: "10,000 concepts: that part of a frame went from about 2.4 ms to 0.07 ms"
---

# Dragging a concept works out its neighbours once, when it is grabbed

## The problem

While a concept is dragged, its neighbours and their neighbours follow. Every frame worked out that
set again, four or five times. For a concept in the middle of the map the set is most of the map,
and it cannot change during the drag.

## What we did

The set is made once at the grab and kept until the release. The frame loop in
`src/widgets/ontology-map/ui/frame-loop/topology-world-motion-frame-stage.ts` reads it. Only inside
an opened dial is the set still filtered each frame, because concepts fade in and out there.

## What it saved

About 2.4 ms a frame before, 0.07 ms after, at 10,000 concepts, measured in Node with a made-up
reach (2026-11-29). Not measured on screen.

## What we compared it with

An earlier way (2026-08-01) compared the places before and after each frame and then updated only
what had moved. It took a drag frame from 4.4 to 3.7 ms and helped only when few concepts moved: at
9 % of them it won, at 33 % it lost, so it had a limit.

## What it can miss, and when to go back

A map that changes during a drag, for example through a save from outside. The drag then ends on the
old neighbours.

## Where the idea came from

Our own profile.

## Commits or pull requests

Commits `f7ebf8483e` and `d8f1ae0e98`.
