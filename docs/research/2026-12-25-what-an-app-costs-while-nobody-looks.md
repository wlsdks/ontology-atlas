---
title: What a resident app costs while nobody looks at it
doc_type: research
status: draft
area: agents
date: 2026-12-25
---

# What a resident app costs while nobody looks at it

How much memory and CPU may Atlas take when it opens by itself with the Mac? Atlas's own page took 586 MB when it was measured, and two launchers of other makers rest
between 380 and 700 MB (S1). So the resting Atlas can hold no page at all. Without one it takes 11 MB, or 15 with its menu bar icon, and almost no CPU, measured on the owner's Mac on 2026-12-25 (below). Once a window has been
open and is dropped, 42 MB stay, and WebKit leaves two helper processes behind that Atlas has to end itself.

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

## Measured on a Mac, 2026-12-25

An Apple M5 Pro with 64 GB, macOS 27.3, on battery, with other sessions at work (load 6 to 10). The app was `main` at `e18d266591` as `pnpm walk` builds it: out of sight, an empty home, no link-time
optimisation. Three edits for the trial were never committed: a start that makes no window, a way to drop and make one, and a plain page of the panel's size. Memory is the physical footprint and CPU the
time of the process, both from `proc_pid_rusage`. No 8 or 16 GB Mac was at hand.

| State | Memory | CPU of one core | Wakeups a second | Read |
|---|---|---|---|---|
| **No window ever made** | 11.3, 11.3 and 11.4 MB | 0.0006, 0.0006 and 0.0007% | 0.14 each | 10 minutes after 3 of rest, three copies side by side |
| The same with the menu bar icon | 14.7 MB | 0.0015% | 0.2 | 45 s, once |
| Window open, 2,000 documents | 826 MB: app 48, page 418, GPU 355, network 5 | not read | not read | once |
| That window dropped, after 0.5 s | 401 MB: the page's process is gone | | | once |
| after 30 s | 74 MB: app 43, GPU 27, network 4 | | | twice |
| after 2 and 4 minutes | 46 MB: app 42, network 4 | | | once |
| the app alone, once both helpers are ended | 42 MB | | | reckoned: they were ended in a small program and not yet in Atlas |
| Panel's page alone, plain | 54 MB: app 20, page 17, GPU 12, network 5 | 0.01% without the app, whose figure held the trial's own driver | not read | 45 s, once |
| The owner's installed Atlas 2.17.13, window open and still | 303 MB: app 47, page 208, GPU 44, network 4 | 0.02% | 2 | 30 s, once |

- **The first row of the budget can be met**, with room. *Why so little:* without a window no folder is read, so no index, map or search model is held, and no page asks anything.
- **A dropped window does not come back to that.** The app keeps 42 MB, which it took to hold the folder. That is under the gate of 60 MB and just over the goal of 40.
- **WebKit's helpers outlive the page.** The GPU process went between 30 s and 2 minutes, the network process still stood after five and a half minutes, and a plain request to end (`SIGTERM`) did nothing to it. To be one process without WebKit 60 s after closing, Atlas has to end them.
  `WKProcessPool` names the first (`_gpuProcessIdentifier`) and `WKWebsiteDataStore` ends the second (`_terminateNetworkProcess`); neither is a public call.
  Tried in a small program of one page, five times: that call ended the network process and `SIGKILL` the GPU one, a page made afterwards worked, and a value the first page had stored a second before was kept each time.
- **A panel is fast enough as a page.** From the call to the drawn page it took 74 to 82 ms in four openings, the first one included; the line was 400 ms. The window's page finished loading 61 ms after it was asked for again, without its folder.
- **One list costs 0.06 s of CPU and 47 MB** (`claude agents --json`, 7 sessions). Every 10 s that is 0.6% of a core, over the gate of the second row by itself.
- **A wait leaves a trace: silence.** The request is written to the session's file before the question stands, then nothing until it is answered. A session that waited had last written 30 minutes before; one that
  worked had been quiet for 179 s. So silence is a reason to ask for the list and never a sign of a wait.
- **Claude Code writes down the wait itself.** Beside its sessions it keeps `sessions/<pid>.json` for each one that runs, with `status` and `waitingFor`. Tried twice with Claude Code 2.1.358 in a virtual terminal: the file read
  *waiting, permission prompt* within 10 ms of the question being seen on the terminal, and *busy* 10 and 20 ms after *Yes* was pressed. In 170 s of eight real sessions nearly every write was a change of state; the rest was a name. A session ended by a
  signal left its file behind. The form is not documented, so Atlas may take a write only as a reason to ask for the list. Files named `*.key` lie in the same folder and hold a secret; they are not to be opened.
- **Not every wait is a person's.** In sessions whose requests a program answered, 30 waits stood for 0.24 to 0.38 s each. A list asked in that moment would call for a person whom nobody needs, so a state has to stand for a second first.
- **Silence would have cost too much.** The first plan asked for the list 3 s, 30 s and 5 minutes after a session fell quiet. Reckoned over the records of 24 sessions and 42 helper agents of 2026-12-25, with 0.06 s for a list and at least 10 s
  between two, that is 0.58% of a core with 2 or 3 sessions at work (the median of 8 stretches of 10 minutes): over the gate of 0.5%. Asked only after a tool was called or a turn ended, it is 0.32%.
- **Asked on a change of state it costs a tenth of that.** `session-signals` ran beside real sessions for 15 minutes: 8 lists, 0.05% of a core, with three sessions that wrote, and the longest way from a change to its list 1 s. With four more sessions that a trial's script
  drove, 24 lists, 0.16% and 9.9 s. Lists were counted and not run, at 0.06 s each. The cost rises with the changes and ends at 0.6% for a settings folder, one list every 10 s; a busier trial came to 0.5% with a first version that waited 0.2 s.
- **macOS tells of a write at once:** 84 of 84 were told, the median 11 ms later, the worst 112 ms with a latency of 0.1 s and 1.5 s with one of 3 s.

**Not measured:** the second row (what reads for three agents without a page does not exist yet), the third with the real panel, Activity Monitor's own columns, a start at login, and a home with real folders granted.

## What stays unproven

- How a start at login is told from one by hand, and what macOS shows then. It needs a login item on the owner's Mac, and their word first.
- What an empty page costs by itself. Raycast's makers wrote about it; their site is for a person to read here, so nothing from it stands in this note.
- What a home with many granted folders adds to a start without a window.
- The figures of other apps are the makers' own or a rival's. None was measured again.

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
