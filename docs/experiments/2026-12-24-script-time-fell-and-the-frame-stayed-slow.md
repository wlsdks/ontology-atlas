---
title: "Script fell from 112 to 5 ms; frames stayed slow"
doc_type: experiment
status: historical
area: product
id: 2026-12-24-script-time-fell-and-the-frame-stayed-slow
date: 2026-12-24
subjects:
  - group map
  - frame time
method: trial
metrics:
  projects: 300
  script_ms_per_frame_point_before: 111.99
  script_ms_per_frame_point_after: 5.11
  frame_ms_median_point_before: 199.7
  frame_ms_median_point_after: 88.0
  script_ms_per_frame_zoom_before: 149.16
  script_ms_per_frame_zoom_after: 25.93
  frame_ms_median_zoom_before: 211.1
  frame_ms_median_zoom_after: 121.1
verdict: adopted
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 64
  load_avg_1m_start: none
  load_avg_1m_max: 68.13
  concurrent_agent_sessions: none
  worktrees: none
  chip: "Apple M5 Pro"
  os: "macOS 27.3 (26C62)"
  node: "v24.16.0"
  pnpm: "10.34.9"
  rustc: "1.100.1 (20ddd0171 2026-11-25)"
  models: "lead: opus unrecorded; implementer: opus high"
  ci_runner: none
  base_commit: "4ef32cab65c0b038e55882d9c89de61c1fd4c0db"
links:
  - docs/improvements/checks/the-graphics-chip-draws-for-browser-tests.md
---

# Script fell from 112 to 5 ms; frames stayed slow

## Question

A map of 300 projects was slow while the pointer stood on a domain that all of
them need. We cut the script behind each frame from 112 to 5 ms. Is it smooth
now? No. The time from one frame to the next fell from about 200 to 88 ms,
which is about 11 frames a second. We had aimed at the script, and most of the
frame was somewhere else.

## Why it mattered

The aim we set was less than 4 ms of script a frame. Our notes then said 112
to 5.1 ms, which is true and sounds finished. The person sees the whole frame.

## Method

A script opened a made-up folder in a browser without a window. Each project
had three domains and six capabilities, so 300 projects make 3,000 concepts.
It then moved the pointer over the busy domain 60 times, and zoomed 20 steps
in and 20 out over it. For each it read two figures:

- **script a frame:** the time the page's own JavaScript ran, from the
  browser's counters, divided by the number of frames;
- **frame to frame:** the median time between two frames.

We compared the feature branch before and after its repairs, and with `main`
at 100 projects. Every pair used the same folder, window size and computer.
Unless said otherwise there was one run of 60 to 130 frames.

**Environment:** one 18-core Mac, shared with other builds. The 1-minute load
was read after some runs only, between 23 and 68. The browser was Chromium
started by Playwright without the option that uses the graphics chip.

## Results

| Action | Version | Script a frame | Frame to frame |
|---|---|---|---|
| Point, 300 projects | before | 111.99 ms | 199.7 ms |
| | after the first repair | 15.60 ms | 95.5 ms |
| | final | 5.11 ms | 88.0 ms |
| Zoom, 300 projects | before | 149.16 ms | 211.1 ms |
| | after the first repair | 51.91 ms | 127.8 ms |
| | final | 25.93 ms | 121.1 ms |
| Point, 100 projects | before | 6.57 ms | 44.1 ms |
| | final | 2.18 ms | 39.7 ms |
| | `main` | 4.91 ms | 41.6 ms |
| Zoom, 100 projects | before | 13.91 ms | 54.0 ms |
| | final | 8.30 ms | 48.4 ms |
| | `main` | 6.67 ms | 40.8 ms |

Three runs after the last pointing change, at 300 projects, gave 4.88 to 5.11 ms of
script and 87.1 to 88.0 ms a frame. At 100 projects, less script than `main`
gave no clear gain in the frame.

**The last step bought nothing visible.** From 15.6 to 5.1 ms of script, the
frame went only from 95.5 to 88.0 ms. A profile put nearly all of the time
outside our functions. It does not say whether that is drawing or waiting.

**We also measured nothing, once.** The first figure for `main` was 0.02 ms,
and `00a889ac61` says "almost none on main". That is wrong. On `main` the
domain stood outside the window, so nothing was under the pointer. When the
script brought it into view and printed what the pointer was on, `main` took
4.6 to 4.9 ms at 100 projects. At 300 we could not bring it into view, so
there is no figure for `main`.

## What we changed

- `00a889ac61`: a line looks only at the projects it could meet, and keeps
  its bend while neither moves.
- `6147e9a5d2`: the gap a line runs through is kept while the map zooms.
- The measuring script now prints what is under the pointer.

We keep the repairs: they remove work that grew with the number of projects.
The next goal should name the frame, not the script.

## What it does not show

- **How it feels in the app.** The app was not measured, and the browser may
  have drawn on the processor. The graphics chip could make the rest of the
  frame much shorter.
- **A gain over `main` at 300 projects.** "Before" is our own unfinished
  branch, which had made this slow.
- **A quiet computer.** Other builds ran, and load differed between runs.
- **The spread of "before".** It is one run.

To check it again, point at a domain that every project needs, read frame to
frame beside script, and print what is under the pointer.

## Sources

- The working session's transcript: the measuring script and the output of
  each run, with load.
- Bodies of `00a889ac61` and `6147e9a5d2`. They report slightly different
  figures (4.9 ms and 27 ms) from runs before the last changes; the table uses
  the final run, on `e6bc91b120`.
- The builder's final report, for `main` at 300 projects.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
