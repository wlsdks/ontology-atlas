---
title: A second web view in a trial app met 7 of 8 marks, but dragging its divider left gaps
doc_type: experiment
status: historical
area: product
id: 2026-12-25-the-page-in-the-engine-atlas-has
date: 2026-12-25
subjects:
  - page under development
  - second web view in the Atlas window
method: trial
metrics:
  pass_lines: 8
  pass_lines_met: 7
  divider_frames_run_1: 629
  divider_frames_with_gap_run_1: 322
  divider_frames_run_2: 616
  divider_frames_with_gap_run_2: 237
  divider_gap_pt_max: 14
  runs_thrown_away: 5
  korean_sentences: 10
  korean_sentences_exact: 10
  snapshot_ms_median: 4.4
  view_memory_mb_closed: 78
  view_memory_mb_open: 179
verdict: inconclusive
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 64
  load_avg_1m_start: 5.7
  load_avg_1m_max: 11.8
  concurrent_agent_sessions: 7
  worktrees: 9
  chip: "Apple M5 Pro"
  os: "macOS 27.3 (26C62)"
  node: "v24.16.0"
  pnpm: "10.34.9"
  rustc: "1.100.1 (20ddd0171 2026-11-25)"
  models: "lead: claude-opus-5-6 unrecorded"
  ci_runner: none
  base_commit: "7d7c8d4e5143a9f9e0b2554ddd6a6108a94a172a"
links:
  - https://github.com/wlsdks/ontology-atlas/pull/5285
  - decision bb8b6127-db6e-46df-a1e8-2869e4d602df
---

# A second web view in a trial app met 7 of 8 marks, but dragging its divider left gaps

## In short

We wanted to show the web page that a person is developing inside our desktop app, next to the app's own page, and to
do it with the web engine that the app already uses instead of adding a browser. In a small trial app, seven of the
eight marks we had set were met. The eighth was missed twice. While the divider between the two views was dragged, a
gap showed in 322 of 629 recorded frames, and in 237 of 616 after a new start.

We keep the engine, and the divider has to be solved first. No person typed in this trial, and one Mac is all we
tried.

## Why we asked

In Ontology Atlas, our desktop app for work with coding agents, we planned to show the page under development beside
the agent that works on it. The plan uses the engine of the system, so that a person has nothing more to install
(decision `bb8b6127-db6e-46df-a1e8-2869e4d602df`).

Three things could only be seen on a Mac: whether this is smooth, whether it takes Korean typing, and whether it gives
its memory back.

## How we tested

We built a small app that held two web views in one window, and fixed eight marks before the runs. They never changed.
Safari showed the same scrolling page on the same Mac, as a reference.

The plan had asked a person to type the Korean sentences. In the trial, no person typed. The trial app made system key
events and sent them to its own window, and the Korean input method of macOS turned them into letters.

For the divider, we recorded the window while the divider was dragged for 5 seconds at 400 points a second, and counted
the frames in which a gap showed between the two views.

**Environment.** The Tauri® framework 2.13.1 and wry 0.58.2 with two views of type `WKWebView`, on a Mac with an Apple
M5 Pro (18 cores, 64 GB) and macOS 27.3. The Mac ran on battery, with its built-in display of 1728x1117 at 120 Hz. It
was one evening, 2026-12-25. Other agent sessions worked on the same Mac, and one of them built Rust code at times.
The load average was 5.7 at the start and 11.8 at most. The agent that ran the trial used `claude-opus-5-6`, and its
effort setting was not recorded.

## What we found

The divider is the one mark that failed, in both runs. The table has one row for each of the eight marks, and a second
one for the divider. A gap is given in points (pt):

| Mark | Measured | Met |
|---|---|---|
| Scroll through 5,000 rows, 3 runs of 10 s | 60.0, 60.1 and 60.1 frames a second; longest frame 18 ms, no gap over 25 ms | yes |
| Korean, 5 sentences in a field and 5 in an editor | 10 of 10 exact | yes, typed by events |
| Open an `http` page of this computer in the app, bundled and with the protections that macOS asks of a released app | opens on `localhost` and `127.0.0.1`, and so does our own development page | yes, signed without a developer certificate |
| The view follows the divider without a visible gap, run 1 | gap in 322 of 629 frames, typically 3 to 7 pt, widest 14 pt | **no** |
| The same after a new start, run 2 | gap in 237 of 616 frames, median 4 pt, widest 10 pt | **no** |
| Take a picture of the page within 300 ms | median 4.4 ms, longest 11.3 ms; 28 ms as PNG, 1744x1800 px | yes |
| Give back 90% of the memory within 60 s | 78 MB before, 179 MB open, 78 MB again within 5 s, three times | yes |
| Our own page answers while the other one hangs | median 1.6 ms, longest 1.7 ms, 20 of 20 | yes |
| The page takes real pointer events | file chooser opens, copying works; the pointer and the app in front stayed as they were 6 of 6 times | yes |

### The gap at the divider

We do not know the cause. Both runs show gaps, so a new start does not remove them. The load was 4.1 in both. We wrote
one repair: move the side that shrinks first, then wait until two frames are drawn. In the trial this code never moved
the divider, so it is untested.

Five earlier recordings, with and without the repair, had shown no gap at all. Then a control showed that the divider
had not moved in them. The app was not active, or the divider had been left elsewhere. We threw all five away. A
recording without a gap proves nothing until something is seen to move in it.

### Scrolling, memory and a page that hangs

Safari ran at 59.8, 60.1 and 60.1 frames a second, with one gap of 52 ms. Another session was building at the end of
that run, which is a likely cause but not a proven one. The two windows were 781 and 868 points high, so Safari is
only a reference here.

The second view has a process of its own, which was gone after we closed the view. With the page in an endless loop,
closing took 1 ms, and the process was gone when we looked after 2 s.

## What we changed

Nothing was built. The plan had said beforehand what each miss would mean. Only scrolling, typing or opening the page
would have sent us to another browser, and any other miss changes the plan first. So the engine stays. The plan and its
research were revised with these figures in the pull request that brought this post.

## What this does not show

- This was one Mac on one evening, with other work running.
- We do not know how it is when a person types. Every key was an event made by the trial.
- The app was signed without a developer certificate, since there was none on this Mac. So a released build was not
  tried.
- We do not know whether the divider can be repaired. The one repair we wrote was never tried on a moving divider.

The result holds for these versions of macOS, Tauri and wry. To test it again, drag the divider while the window is
recorded, check first that it moved, then count the frames with a gap. The code of the trial was kept outside the
repository and deleted.

## Details

Besides the marks, we tried to lead the view to five places it must not open: a link, a redirect, a new window, a
`file:` address and a frame of another site. All five were refused.

The input method works only while the window is the one that takes the keys. Otherwise Latin letters arrive.

## Sources

- The facts file of the trial of 2026-12-25, which is not public: every figure above.
- Pull request #5285: the plan, its marks before the runs, and the typing by a person.
- Decision `bb8b6127-db6e-46df-a1e8-2869e4d602df`: the choice of engine.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-25, except where it names a later day.

Text CC BY 4.0; code MIT.

Tauri® is a trademark of its respective owner.

Reworded (2027-01-02): the first version is in the repository's history.
