---
title: "The app is measured while nobody sees it"
doc_type: improvement
status: current
area: desktop
date: 2026-12-18
result: "a measuring run no longer takes the screen, with the same 120 frames a second"
---

# The app is measured while nobody sees it

## The problem

To measure the real app, a run opened its window over whatever the person was doing. Hiding the
window was no way out: the system's browser engine stops a page nobody can see, and the figures are
then wrong.

## What we did

The window is fully transparent, lets clicks through and never takes the focus. The system counts
such a window as visible. Two more settings were needed. After 46 s macOS moved the page to its slow
background class. And a locked screen hid the page. The run reads the class with every sample and
fails if it has changed. The code is in `scripts/perf/perf-app-open.mjs` and
`src-tauri/src/app_shell/window.rs`.

## What it saved

120 frames a second, and 95 of 100 frames within 10 to 12 ms, as with the visible window
(2026-12-16). With a locked screen, a run with 2,000 files records every value (2026-12-18).

## What we compared it with

The visible window, as the reference.

## What it can miss, and when to go back

A new version of the system may treat such a window differently. The run then fails or shows another
number of frames, so compare that number first. One display with 60 and another with 120 frames a
second also give different figures; the window always opens on the main one.

## Where the idea came from

Our own tries; the settings are the system's.

## Commits or pull requests

Commits `9a250541c0`, `3f8d25652c`, `31b0300269`.
