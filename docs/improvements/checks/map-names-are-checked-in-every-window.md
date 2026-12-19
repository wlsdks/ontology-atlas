---
title: "The map's names are checked in every window"
doc_type: improvement
status: current
area: map
date: 2026-12-19
result: "stopped 3 of 13 past defects it was tried on; found two live defects on its first run"
---

# The map's names are checked in every window

## The problem

Names on the map were cut, covered by a panel or missing, each time in a window of another size. Each fix
brought a test for the window and the folder where it was seen.

## What we did

One test opens three folders in six window sizes, from the smallest the app allows, on the simulated map.
In each it looks at the map at rest and with a quarter of the concepts selected in turn, so that all are
selected once or more. No name may be cut, covered or placed on another, and none may be missing where
there was room. The test is `src/widgets/ontology-map/ui/flat-motion/fits-every-window.test.tsx`; the
rules are in `tests/helpers/map-motion/window-fit-judge.ts`.

## What it saved

It led to two fixes: a selected name ran 163 px under the side panel in a 1160 px window, and the camera
stopped 36 px short near the map's edge. Put back one at a time, it stopped 3 of 13 past defects of
this kind; all three were about names on the map. Of the 3 kept aside until it was finished it stopped
none. It takes 17 s alone (2026-12-19, one run on a loaded Mac).

## What we compared it with

Running the browser tests for overflow on each pull request. They see every page, but need a built app and
a browser, more than the 30 s we allowed.

## What it can miss, and when to go back

Only the map's names. A cut button on another page, or a map zoomed out by hand, stays unseen. One name
that is missing by design is listed in the test. If that list grows past a few, the rules are wrong.

## Where the idea came from

The simulated map we already had ([its file](map-motion-is-played-on-a-simulated-clock.md)). We used no
other tool.

## Commits or pull requests

Commits `e5e6d4cc7e`, `273252910c` and `87db64c0b6`.
