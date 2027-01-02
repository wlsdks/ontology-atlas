---
title: Cutting script time from 112 to 5 ms a frame left the map at about 11 frames a second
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

# Cutting script time from 112 to 5 ms a frame left the map at about 11 frames a second

## In short

A map of 300 projects was slow while the pointer stood on one item that all of them need. We cut the JavaScript behind
each frame from 112 to 5 ms and asked whether the map was smooth now. It was not. The time from one frame to the next
fell from about 200 to 88 ms, which is about 11 frames a second. We had aimed at the script, and most of the frame was
spent somewhere else.

We keep the repairs, and the next goal should name the frame. The figures come from a test browser on a busy Mac. In
the app, which we did not measure, the frame may be much shorter.

## Why we asked

Our desktop app, Ontology Atlas, draws a codebase as a map. Each project on it is split into domains, which are its
areas, and lines show what needs what. When every project needs the same domain, pointing at it makes the map work
hard.

We had set a goal of less than 4 ms of script for each frame. Our notes after the repairs said 112 to 5.1 ms, which is
true and sounds finished. But nobody sees script time. A person sees the whole frame.

## How we tested

A program opened a made-up folder in a browser without a window. Each project had three domains and six capabilities,
which are the things the code can do. With 300 projects, that makes 3,000 items on the map. The program moved the
pointer over the busy domain 60 times, and then zoomed 20 steps in and 20 steps out over it. It read two figures:

- Script a frame is the time that the page's own JavaScript ran, from the browser's counters, divided by the number of
  frames.
- Frame to frame is the median time between two frames.

We compared our feature branch before and after the repairs. At 100 projects we also compared it with `main`. Each
pair used the same folder, window size and computer. Unless we say otherwise, a figure comes from one run of 60 to 130
frames.

**Environment.** A Mac with an Apple M5 Pro (18 cores, 64 GB) and macOS 27.3, shared with other builds. We read the
1-minute load after some of the runs only, and it was between 23 and 68. The browser was Chromium, started by
Playwright without the option that draws with the graphics chip.

## What we found

### The script shrank, and the frame stayed long

At 300 projects, the later repairs cut the script again and hardly moved the frame. "Before" is our feature branch
without the repairs, and "final" is the branch with all of them:

| Action | Version | Script a frame | Frame to frame |
|---|---|---|---|
| Pointing | before | 111.99 ms | 199.7 ms |
| | after the first repair | 15.60 ms | 95.5 ms |
| | final | 5.11 ms | 88.0 ms |
| Zooming | before | 149.16 ms | 211.1 ms |
| | after the first repair | 51.91 ms | 127.8 ms |
| | final | 25.93 ms | 121.1 ms |

The script did not reach the goal of 4 ms either. Three runs after the last change to pointing gave 4.88 to 5.11 ms of
script and 87.1 to 88.0 ms from frame to frame.

We do not know where the rest of the frame goes. A profile put nearly all of it outside our own functions, and it does
not say whether that time is drawing or waiting.

### Once we measured nothing at all

Our first figure for `main` was 0.02 ms of script a frame, and the message of commit 00a889ac61 says "almost none on
main". That is wrong. On `main` the busy domain stood outside the window, so there was nothing under the pointer.

We then had the program bring the domain into view and print what the pointer was on. With that, `main` took 4.6 to
4.9 ms at 100 projects. At 300 projects we could not bring the domain into view, so we have no figure for `main`
there.

## What we changed

- 00a889ac61: a line looks only at the projects it could meet, and it keeps its bend while neither moves.
- 6147e9a5d2: the gap that a line runs through is kept while the map zooms.
- The measuring program now prints what is under the pointer.

We keep the repairs because they remove work that grew with the number of projects.

## What this does not show

- We do not know how it feels in the app. The test browser may have drawn on the processor, and the graphics chip
  could make the rest of the frame much shorter.
- At 300 projects we cannot claim a gain over `main`. "Before" is our own unfinished branch, which had made this slow.
- At 100 projects there is no clear gain over `main` in the frame when pointing, and zooming was slower: 48.4 ms from
  frame to frame, against 40.8 ms on `main`.
- The computer was busy with other builds, and the load differed between runs.
- "Before" is one run, so we do not know its spread.

To check it again, point at a domain that every project needs, read frame to frame beside script, and print what is
under the pointer.

## Details

The same test at 100 projects, with `main` beside our branch:

| Action | Version | Script a frame | Frame to frame |
|---|---|---|---|
| Pointing | before | 6.57 ms | 44.1 ms |
| | final | 2.18 ms | 39.7 ms |
| | `main` | 4.91 ms | 41.6 ms |
| Zooming | before | 13.91 ms | 54.0 ms |
| | final | 8.30 ms | 48.4 ms |
| | `main` | 6.67 ms | 40.8 ms |

## Sources

- The record of the working session: the measuring program and the output of each run, with the load. It is not
  public.
- The messages of commits 00a889ac61 and 6147e9a5d2. They give slightly different figures (4.9 ms and 27 ms), from
  runs before the last changes. The tables use the final run, on e6bc91b120.
- The final report of the agent that made the repairs, for `main` at 300 projects.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-24, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
