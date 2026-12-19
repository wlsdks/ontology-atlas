---
title: "Map motion is tested on a simulated clock, without a browser"
doc_type: improvement
status: current
area: map
date: 2026-12-19
result: "browser time of twelve specs fell from 737 s to 142 s, and more planted faults are caught"
---

# Map motion is tested on a simulated clock, without a browser

## The problem

Map specs are 43 % of all browser test time, and most of that is waiting for motion to finish.

## What we did

The tests mount the real map with the real Rust layout, but step the clock by hand. Nothing waits:
the test asks for the next frame and reads what the map drew, call by call, or on Neural the pose.
Each browser spec keeps one journey with a real mouse. The folders are `flat-motion/`, `hex-motion/`
and `neural-motion/` in `src/widgets/ontology-map/ui/`; `map-view-switch.test.tsx` plays the switch
between Flat and Hex.

## What it saved

Four specs: browser time 220 s, then 45 s, with 8 to 20 s of simulation in its place. Seven more:
422 s, then 91 s, with 32 s of simulation. Of 11 and 27 faults planted on purpose, the simulation
caught all; the old specs caught 10 and 25 (2026-12-19).

The view switch: 95 s, then 6 s, with 5 s of simulation (one Mac, one run each). Of 21 faults the
simulation caught all, the old spec 17.

Reading every frame also found two defects: a lit line drawn through a lit name, and a switch that
glided to the places of the folder seen before.

## What we compared it with

Faster specs in real time, which still wait. Comparing pictures, refused: the result differs by
machine.

## What it can miss, and when to go back

Real fonts, dropped frames, the browser's own drawing, every pixel of Neural's WebGL picture, and a
panel whose recorded place has gone stale. The journeys and the release run cover those. Move a
check back to the browser when a fault of that kind gets through.

## Where the idea came from

Flutter's [recording
canvas](https://github.com/flutter/flutter/blob/master/packages/flutter_test/lib/src/mock_canvas.dart),
the simulation tests of [FoundationDB](https://apple.github.io/foundationdb/testing.html) and of
[TigerBeetle](https://tigerbeetle.com/blog/2023-07-11-we-put-a-distributed-database-in-the-browser).
Read for the idea; no code was taken.

## Commits or pull requests

Pull request 4685; commits `bef49ac437`, `8101bd3241`, `1232b26f8c`, `f2c0edb44c` and `7d464e1dff`
for the second set; `3a1a0daa53` for the view switch; `4152595926` and `104782baf7` for the defects.
