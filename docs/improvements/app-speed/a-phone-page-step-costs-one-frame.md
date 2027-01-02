---
title: "A step of the phone's Overview costs one late frame at most"
doc_type: improvement
status: current
area: release
date: 2027-01-02
result: "late frames in one scroll through the page: 7 in the first build, 1 or 2 now"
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

## What it saved

Headless Chromium on an Apple Silicon Mac, processor slowed four times, 390x760 at three pixels a
point, one touch scroll of 3,600 px, two runs each on the same day. Frames over 25 ms: 7 and 6
before, 2 and 1 after. Pieces of the page painted: 245 before, 63 after; 568 to 578 on the page of
2.25.0, which had no late frame on that stretch.

## What we compared it with

Measuring once alone: it left 7 and 8 late frames, so the layers and the tick did the work.

## What it can miss, and when to go back

It was not tried on a real phone. Eleven layers in the window take graphics memory; a
phone that drops them shows it as a flash when a step begins.

## Where the idea came from

Our own measurements.

## Commits or pull requests

The branch `feat/overview-made-for-phones`.
