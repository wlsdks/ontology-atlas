---
title: The engine Atlas has shows the page, but the divider gaps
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
  runs_thrown_away: 3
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

# The engine Atlas has shows the page, but the divider gaps

## Question

Can Atlas show the web page a person is developing in a second view of the engine it already uses, beside its own
page, instead of adding a browser? Mostly: seven of eight pass lines held. The eighth missed twice. While the
divider between the two views was dragged, a gap showed in 322 of 629 recorded frames, and in 237 of 616 after a
new start.

## Why it mattered

The plan (decision `bb8b6127-db6e-46df-a1e8-2869e4d602df`) shows the page in the system's own engine, with nothing
more to install. Whether that is smooth, takes Korean typing and gives its memory back could only be seen on a Mac.

## Method

A small trial app, built with the Tauri® framework 2.13.1 and wry 0.58.2, held two WKWebViews in one window. The
eight pass lines were fixed before the runs and never changed. Safari showed the same scrolling page on the same
Mac as a reference.

**No person typed.** The trial made system key events and handed them to its own window; the Korean input method
of macOS made the letters from them.

Environment: one Mac, one evening, on battery, built-in display of 1728x1117 at 120 Hz. Other agent sessions
worked on it, and one built Rust code at times. The load in the frontmatter covers the whole evening; the
divider's own is given below. The model's effort setting was not recorded.

## Results

| Pass line | Measured | Passed |
|---|---|---|
| Scroll 5,000 rows, 3 runs of 10 s | 60.0, 60.1, 60.1 frames/s; longest frame 18 ms, no gap over 25 ms | yes |
| Korean, 5 sentences in a field, 5 in an editor | 10 of 10 exact | yes, typed by events |
| An `http` page of this computer in the bundled, hardened app | opens on `localhost` and `127.0.0.1`; our own development page too | yes, signed ad hoc |
| Divider dragged for 5 s at 400 pt/s, run 1 | gap in 322 of 629 frames, typically 3 to 7 pt, widest 14 pt (load 4.1) | **no** |
| The same after a new start, run 2 | gap in 237 of 616 frames, median 4 pt, widest 10 pt (load 4.1) | **no** |
| Picture of the page, within 300 ms | median 4.4 ms, longest 11.3 ms; 28 ms as PNG, 1744x1800 px | yes |
| 90% of the memory back within 60 s | 78 MB, 179 MB open, 78 MB again within 5 s, three times | yes |
| Atlas's side answers while the page hangs | median 1.6 ms, longest 1.7 ms, 20 of 20 | yes |
| Real pointer events | file chooser opens, copy works; pointer and front app unchanged 6 of 6 | yes |

**The divider (cause unknown).** Both runs show gaps, so a new start does not remove them. We wrote one repair:
move the side that shrinks first, then wait for two drawn frames. In the trial it never moved the divider, so it is
untested.

**Five clean recordings were thrown away (shown).** Five divider recordings, with and without the repair, had given 0 gaps. A control then showed
that the divider had not moved at all: the app was not active, or the divider had been left elsewhere. A
recording without a gap proves nothing until something is seen to move.

**Scrolling (likely).** Safari ran at 59.8, 60.1 and 60.1 frames/s, with one gap of 52 ms. Another session's build
ran at the end of that run, which fits the gap but does not prove its cause. The two windows were 781 and 868 pt
high, so this is a reference, not a ranking.

**Memory and the hang (shown).** The view has a process of its own. It was gone after closing. With the page in an
endless loop, closing took 1 ms and the process was gone when looked at after 2 s.

**Beside the pass lines.** A link, a redirect, a new window, a `file:` address and a frame of another site were all
refused, 5 of 5.

**A trap:** the input method works only while the window is the key window. Otherwise Latin letters arrive.

## What we changed

The figures went into the plan's research file and the plan was revised, both in the pull
request that brought this post. The plan had
said what each miss means: only scrolling, typing or opening the page would have sent us to another browser; any
other line changes the plan first. So the engine stays and the divider has to be solved. Nothing was built.

## What it does not show

- **Other machines.** One Mac, one evening, with other work running.
- **A person's typing.** Every key was an event made by the trial.
- **A released build.** The app was signed ad hoc; no Developer ID was on this Mac.
- **That the divider can be repaired.** Nothing that moved it closed the gap.

The result holds for these versions of macOS, Tauri and wry. To test it again, drag the divider while recording the
window, check first that it moved, then count the frames with a gap. The trial code was kept outside the repository
and deleted.

## Sources

- The trial session's facts file of 2026-12-25: every figure above.
- Pull request #5285: the plan and its pass lines, before the runs.
- Decision `bb8b6127-db6e-46df-a1e8-2869e4d602df`: the choice of engine.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.

Tauri® is a trademark of its respective owner.
