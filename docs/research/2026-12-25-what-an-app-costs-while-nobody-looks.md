---
title: What a resident app costs while nobody looks at it
doc_type: research
status: draft
area: agents
date: 2026-12-25
---

# What a resident app costs while nobody looks at it

How much memory and CPU may Atlas take when it opens by itself with the Mac? Atlas's own page took 586 MB when it was measured, and two launchers of other makers rest
between 380 and 700 MB (S1). So the resting Atlas can hold no page at all. How little its native part can take is not known: no maker's figure that we may use says it.

## Findings

| App at rest | Memory | CPU of one core | Who says so, and how |
|---|---|---|---|
| Raycast 2.18 | 384 MB, 651 after deep rest | 3.28%, 2.78 after deep rest; 63 wakeups a second | the maker of a rival, script published (S1), M4 Max, macOS 27.3, 2026-12-22 |
| Asyar 0.1.3, a launcher on Tauri like Atlas | 525 MB, 702 after deep rest | 0.97%, **0.26** after deep rest; 20 wakeups a second | its own maker (S1), same run |
| AirStats, a native monitor that samples | "a few megabytes" | 0.046% | its maker (S2), method not told |
| mac-stats, a Tauri monitor | not given | about 0.5% | its maker (S3), method not told |
| Blip, a native monitor that looks every 2 s | about 250 MB | not given | its maker (S4) |

- **The figure people see.** The script of S1 sums the physical footprint of all of an app's processes, which it gives as the Memory column of Activity Monitor. Shared parts can be counted twice in a sum.
- **Energy Impact** is a mix of CPU, wakeups and more, with weights for each Mac model, and follows real power poorly (S5). So the gate holds CPU time and wakeups, and Energy Impact is only looked at.
- **What people object to** is an app that adds itself to the login items unasked and comes back after each update (S6, 13 replies). A start at login can carry an argument that tells it from a start by hand (S7).
- **A native look is no promise.** Blip is native and rests at 250 MB; drawing and polling decide it.

**Measured for this note.** `claude agents --json` of version 2.1.358, on a Linux machine of 4 cores, with an empty list: 0.04 s of CPU and 78 MB at its highest, in six of eight runs. Atlas's own reader calls it a
140 MB program (`src-tauri/src/work_status/agent_sessions/pace.rs`). Asked every 10 s, that alone is about 0.4% of a core for each folder in which Claude Code keeps its settings. A Mac may differ.

**Read in this repository** at `cb5e9c1c58`:

- There is no start without the window: it stands in `tauri.conf.json:15` and is shown in `setup`, at `Ready` and at `Reopen` (`src-tauri/src/lib.rs:503`, `:1039`, `:1046`). The page is kept from sleeping (`backgroundThrottling`).
- The page was measured at 586 MB with 2,000 documents and 981 MB with 20,000 ([performance strategy](../specs/2026-11-20-performance-strategy.md)). The main process has a limit there and no figure.
- Two things look every minute with no page: the rule for build output (`work_status/build_output/watch.rs:25`) and the harness check (`harness_improve/runtime/schedule.rs:10`).
- The clock of schedules runs in the page (`src/views/library/lib/rounds/use-rounds-runner.ts:973`). Without a page no schedule runs.
- An agent in Atlas's own chat ends when its page is gone (`src-tauri/src/lib.rs:1070-1086`). A task in a terminal is held by Rust.
- `pnpm perf:app-open` already reads the footprint of the app and its page and an idle CPU over 60 s, with a limit of 0.5% (`scripts/perf/budgets.json`).

## What stays unproven

- What Atlas's own main process takes on a Mac with no page. Nobody has measured it; it decides whether 60 MB can be met.
- What an empty page costs by itself. Raycast's makers wrote about it; their site is for a person to read here, so nothing from it stands in this note.
- Whether macOS gives all of a page's memory back when the page is dropped, and how soon.
- Whether Claude Code writes to its folder each time it stops to ask, which the plan to wake on a file change needs.
- The figures above are the makers' own or a rival's. None was measured again.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Asyar, latest benchmark](https://raw.githubusercontent.com/Xoshbin/asyar/main/benchmarks/results/latest.md) and [method](https://raw.githubusercontent.com/Xoshbin/asyar/main/benchmarks/README.md) | Xoshbin, 2026-12-22 | 2026-12-25, part | not checked; ideas only | two launchers at rest; all processes summed | ours | measured |
| S2 | [AirStats](https://github.com/byrencheema/airstats/wiki) | byrencheema, undated | 2026-12-25, part | not checked; ideas only | CPU of a native monitor | ours | asserted |
| S3 | [mac-stats](https://github.com/raro42/mac-stats/wiki) | raro42, undated | 2026-12-25, part | not checked; ideas only | idle CPU of a Tauri item | ours | asserted |
| S4 | [Blip](https://github.com/blaineam/blip) | blaineam, undated | 2026-12-25, part | not checked; ideas only | memory of a native monitor | ours | asserted |
| S5 | [Activity Monitor, battery status menu and top](https://source.firefox.dev/docs/performance/activity_monitor_and_top.html) | Mozilla, undated | 2026-12-25, part | not checked; ideas only | what Energy Impact mixes | ours | asserted |
| S6 | [Stop forcing me to open Figma at login](https://forum.figma.com/suggest-a-feature-11/stop-forcing-me-to-open-figma-at-login-46562) | Figma's users, undated | 2026-12-25, part | no licence seen; ideas only | what people object to | ours | asserted |
| S7 | [tauri-plugin-autostart 2.5.1](https://docs.rs/crate/tauri-plugin-autostart/latest/source/src/lib.rs) | Tauri Programme, undated | 2026-12-25, part | Apache-2.0 or MIT; nothing copied | a start at login can carry an argument | ours | asserted |
