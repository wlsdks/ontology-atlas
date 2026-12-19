---
title: "A map that is left gives its drawing memory back at once"
doc_type: improvement
status: current
area: map
date: 2026-12-19
result: "27.5 MB and more, which had still been held seven screens later"
---

# A map that is left gives its drawing memory back at once

## The problem

The map draws into a canvas, a block of memory with every pixel. After leaving the map, that block
stayed until the engine cleaned up, which it put off for minutes. Seven screens later it was still
there.

## What we did

Whoever gives a canvas its size now sets it to zero when leaving, through
`src/shared/lib/map-canvas/release-canvas.ts`. A second canvas that draws only light had the full
size as soon as a map opened. It now starts with one pixel and takes the map's size when there is
light to draw.

## What it saved

The map's canvas held 27.5 MB in the test window and the light's 6.9 MB (2026-12-19). The first
press on a concept costs the same as before: the longest frame is 48 to 52 ms both ways.

## What we compared it with

Waiting for the engine to collect the canvas, the state before. For the light, shrinking the canvas
again: a WebGL canvas in the page does not give its memory back when it shrinks.

## What it can miss, and when to go back

A canvas that is made without this rule. A browser test adds up the bytes of every canvas a page
made and fails when one is still held. It does not look at the size of the process, which varies.

## Where the idea came from

Our own recordings.

## Commits or pull requests

Commits `7974030204` and `5d13337c4a`.
