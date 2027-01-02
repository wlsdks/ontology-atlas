---
title: "A step of the phone's Overview costs one late frame at most"
doc_type: improvement
status: current
area: release
date: 2027-01-02
result: "late frames in one scroll through the five steps: 7 in the first build, 0 to 2 now"
---

# A step of the phone's Overview costs one late frame at most

## The problem

On a phone the Overview keeps one window of the app on the screen and changes it at each of five
steps. In the first build of it each change held up a frame while the finger moved.

## What we did

- The window's sheets are measured when the window gets its size, not at each step
  (`useWholeRows` in `ui/phone/PhoneWindow.tsx`).
- The tick of a finished task is a drawn line. As a letter it stood in a font that was not loaded
  yet, and its arrival laid out the whole page again.
- Rows and sheets keep their own layers (`will-change`), and the window is laid out alone
  (`contain: strict`).
- Every sign of a task's state is always in the page and the style shows one, and sheets that are
  closed are hidden by `visibility` alone, without `inert`. A part that came or went had the style of
  373 elements worked out again, since rules of the site look at the whole page with `:has()`.
- The bold name of each step is in the page from the start, unseen, so its letters are ready before
  the finger moves. Without it the first step laid out the page for 17 to 24 ms.

## What it saved

Headless Chromium on an Apple Silicon Mac, processor slowed four times, 390x760 at three pixels a
point, one touch scroll of 3,600 px, two runs each on the same day. Frames over 25 ms: 7 and 6
before, 2 and 1 after. Pieces of the page painted: 245 before, 63 after; 568 to 578 on the page of
2.25.0, which had no late frame on that stretch.

The same day the page grew from five steps to eight features more. One touch scroll through all of
its 12,016 px, ten runs, about 664 frames each, while other work kept the processor busy: 0 to 2
frames over 25 ms at the steps in every run, and none in four of them. Layout at the first step:
17 to 24 ms before the last two changes, 1 ms after. One run of the ten had two late frames in
the new part; in other batches that day a run had up to seven there, at no fixed place.

## What we compared it with

Measuring once alone: it left 7 and 8 late frames, so the layers and the tick did the work.

Two more were tried and taken out, for they changed nothing we could measure: drawing a step with
`startTransition`, and `memo` around the parts of the window that stay the same.

## What it can miss, and when to go back

It was not tried on a real phone. Eleven layers in the window take graphics memory; a
phone that drops them shows it as a flash when a step begins.

## Where the idea came from

Our own measurements.

## Commits or pull requests

The branch `feat/overview-made-for-phones`.
