---
title: "The Mac's graphics chip draws for browser tests"
doc_type: improvement
status: current
area: process
date: 2026-12-19
result: "processor time of six map specs fell from 326 s to 228 and 213 s"
---

# The Mac's graphics chip draws for browser tests

## The problem

A browser without a window draws 3D pictures on the processor by default. Every map spec pays for
that, and so does everything else on the machine.

## What we did

On a Mac outside CI, the tests start Chromium with `--use-angle=metal`, which sends the drawing to
the graphics chip. It is one option in `playwright.config.ts`.

## What it saved

Six map specs, two runs each way in turn: processor time 326 and 326 s before, 228 and 213 s after.
Elapsed time 248 and 253 s before, 243 and 233 s after. All 18 tests passed each time (2026-12-19).
The gain is in processor time; the wait is nearly the same.

## What we compared it with

Leaving it as it was. No other option was measured.

## What it can miss, and when to go back

A picture that differs between a Mac and CI, which still draws on the processor. The release run is
CI's, so such a difference shows there. The Neural view also changes its way of drawing: WebGL with
the chip, the 2D canvas without it. A spec that reads its pixels or strokes therefore names the
painter in the address (`?neuralgl=off` or `=force`). Take the option out if a spec starts to depend
on it.

## Where the idea came from

Chromium's own start options.

## Commits or pull requests

Commit `7f5c3d96db`.
