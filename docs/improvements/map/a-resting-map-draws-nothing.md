---
title: "A map that does not move draws nothing"
doc_type: improvement
status: current
area: map
date: 2026-09-28
result: "12,000 concepts at rest: from 120 frames a second to 0"
---

# A map that does not move draws nothing

## The problem

The app stays open beside an agent all day. With the map merely on screen, six seconds without input
cost about six seconds of processor time (2026-07-28): the whole canvas was drawn again every frame.

## What we did

The map keeps a short list of reasons to draw: input, a running movement, a new world, a resize.
When none holds for 1.2 s, the loop stops asking for frames. First it only skipped the drawing;
since September it really stops, and each event that needs a frame wakes it. Decorative motion has
an end of its own. The rule is in `src/widgets/ontology-map/model/ambient/idle-gate.ts`.

## What it saved

12,000 concepts in a browser (2026-09-28): 120 frames a second at rest before, 0 after. Awake, the
work per frame fell from 10.0 to 4.4 ms through other changes in the same pull request.

## What we compared it with

The earlier version, in which the loop ran on and only skipped the drawing. It cannot forget to
wake, but it kept the page awake.

## What it can miss, and when to go back

A change that forgets to wake the map leaves an old picture until the pointer moves. The pull
request names this as the sign to go back. Three leaks of this kind were closed in August: a
rotation, a forgotten hover and a hidden movement each kept the map awake.

## Where the idea came from

Our own recordings.

## Commits or pull requests

Commits `d848d911cd`, `d052676c09`, `4ccf5b2acc`; pull request 2093.
