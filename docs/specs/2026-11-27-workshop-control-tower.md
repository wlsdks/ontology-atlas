---
title: "Workshop: a control tower for this computer's load"
doc_type: spec
status: superseded
superseded_by: [docs/specs/2026-12-09-workshop-tower.md]
area: git
date: 2026-11-27
decisions: []
supersedes: [docs/specs/2026-11-22-work-status-coordination.md]
---

# Workshop: a control tower for this computer's load

**In one minute.** A band at the top of Workshop says in one word whether this computer is keeping
up (Room to spare, Busy, Overloaded), draws who uses its cores and memory, one segment per agent
session with the subagents it is running and their model, and says how many worktrees running
work it keeps up with. It replaces the header's
"Memory is running low", "CPU is full" and "GPU is full". This slice only reads. The controls that
follow, each on one press, are in `docs/specs/2026-11-27-workshop-control-tower-controls.md`
under `docs/records/decisions/2026-11-27-workshop-control-tower-actions-ed30a160-8c82-4942-a3ca-40c0e59f1c53.md`.
Atlas never ends an agent session. This spec and that one supersede
`docs/specs/2026-11-22-work-status-coordination.md` (slices 12 to 17, never built).

## Person and moment

The owner runs many Claude Code sessions with subagents in worktrees and opens Workshop to see
them. His words, 2026-11-27, translated from Korean: "Isn't there a feature that judges and shows
whether sessions on this PC are managed properly and efficiently, and whether each AI agent's
subagents are running? It should show how much of this PC's capacity is being used, and let me
control it. If too many subagents are used, or too many worktree jobs run, warn about it and, if
possible, even allow control commands. Visualise it like a control tower."

His screenshot of that day, relayed by the lead and not saved to a path: the header "24 worktrees
on this Mac · 35 merges today · memory is short · CPU is full"; four stage rooms; below them
"8 working · 17 worktrees" grouped by session, Claude Code 1 holding 12 worktrees and Claude Code 2
three; each card with branch, state, commits and last commit. No judgment, capacity picture or
control. Later that day, relayed by the lead: subagents must be seen in this first slice, with
each one's model, so he can tell whether a model he does not want is ever used. Nobody learning
coding agents, or not writing code, has been watched here (criterion 8).

## Today

**In the code** (`origin/main`, `07e3a4f3ee`):

- **The header's load words.** "Memory is running low" after two samples at macOS's warning or
  critical pressure; "CPU is full" and "GPU is full" after six samples at 90 % or more; each clears
  after six samples below (`src/shared/lib/work-status/signals/load.ts:9-16`, `:117-134`). Pressing
  one outlines the three heaviest rooms (`src/views/work-status/ui/WorkStatusPage.tsx:124-128`;
  `load.ts:81-89`).
- **The load read.** The page asks every 5 s while Workshop is visible
  (`src/views/work-status/model/use-worktree-load.ts:6`). Each answer gives memory and CPU per
  worktree, per tool group and per session pid the page sent, and for the Mac memory used and total,
  pressure, CPU cores in use, core count and GPU percent (`src-tauri/src/work_status/load.rs:46-71`).
  Pressure is `kern.memorystatus_vm_pressure_level` (`load/source.rs:94`, `:214-217`). No load
  average is read.
- **A fresh start.** Load state starts empty on every mount (`use-worktree-load.ts:24-37`), and the
  first sample after a start carries no CPU figure (`use-worktree-load.ts:29-33`).
- **Session figures** come back only for pids the page sends, and it sends them only in By session
  (`WorkStatusPage.tsx:83-87`).
- **Subagents** are seen only as a worktree's lock, whose pid is the session's
  (`src-tauri/src/work_status/worktrees/lock.rs:1-3`); a subagent without a worktree has no trace.
  The session list never reads `sessionId` (record `929c2179`).
- **A working folder** is read for processes under an agent program and for `java`
  (`src-tauri/src/work_status/agent_processes.rs:213-219`, `load.rs:163`).
- **Windows** reads no process or load (`.claude/rules/surfaces.md:104`).

**Measured on the owner's Mac, 2026-11-27, 22:41 to 22:50** (Apple M2 Max, 12 cores of which 8
performance, 64 GiB, macOS 27.0; `sysctl`, `uptime`, `top`, `ps`; outputs kept in the session
scratchpad, not committed, since they hold folder names):

- **CPU% saturates; load does not.** At load 22.1 on 12 cores `top` showed 0.9 % idle, the same
  "full" Atlas shows at load 104 (`docs/specs/2026-11-21-work-status-destination.md:119`).
- **Where the knee is.** A 0.25 s CPU-bound loop, wall time over CPU time, against 1-minute load
  over cores: 1.40 → 1.05, 1.67 → 1.17, 1.80 → 1.01, 2.23 → 1.09, 2.33 → 1.10 and 1.50,
  2.59 → 1.07, 2.86 → 2.45, 2.91 → 5.45. Below about 2.3 a short task barely slows; near 2.9 it
  takes 2 to 5 times as long.
- **Who used it.** Of 8.0 cores the owner's processes used, 6.1 were one Claude Code session's tree,
  0.7 another's and 1.3 outside every agent; the four `claude` programs themselves used 0.13 core
  together. The busiest processes were headless Chrome, Node, `rustc` and `git`.
- **Memory.** 63 GB used of 64 GB, 26 GB of it compressed, no swap, pressure level 1 (normal):
  "used" would read as full while macOS says normal.
- **Locks.** 25 worktrees; 8 locks name one session's pid and 1 another's.

**Subagent files, measured by the lead and the product planner, 2026-11-27, 23:10 to 23:55** (Claude
Code under an Orca profile, config home `~/Library/Application Support/orca/claude-profiles/<id>/home`;
four profiles hold this project):

- Each subagent leaves `agent-<id>.meta.json` and `agent-<id>.jsonl` in
  `<config>/projects/<session cwd as dashes>/<session id>/subagents/`, under its parent session's
  folder even when it has a worktree. One session had 27 pairs; the lead counted 492 in the project.
- A meta file has exactly twelve keys: `agentType`, `description`, `isBuiltIn`, `model`,
  `pickedEffortModel`, `requestNonInteractive`, `requestShape`, `spawnDepth`,
  `spawnedWithWorktree`, `toolUseId`, `worktreeBranch`, `worktreePath`. None says running or
  finished. `description` is text the agent wrote.
- When a subagent stops, its parent session's own `.jsonl` gains a user record whose text begins
  `<task-notification>`, with `<task-id>` the agent's id and a `<status>`; values seen: `completed`,
  `failed`, `killed`, `stopped`. 455 such records in one session's file of 66 MB. The same tags
  also appear quoted inside tool output, so only the record's own opening counts.
- A running subagent's `.jsonl` was written 11 s earlier; finished ones minutes to hours. A
  subagent waiting on a long command writes nothing meanwhile.
- A subagent is no process: 5 `claude` processes ran for about 4 sessions while subagents worked.

Unknown: whether the knee holds for checks that run minutes rather than 0.25 s; how efficiency
cores change it; any Mac but this one; how a running subagent's load compares with an idle one's.

## Patterns that already worked

| Pattern | Mechanism, and why it worked | How it fails | Atlas borrows | New in Atlas |
|---|---|---|---|---|
| Activity Monitor's Memory Pressure graph ([Apple](https://support.apple.com/kb/PH19650)) | judges memory by the system's own pressure, green, yellow, red, not by bytes used | people read "memory used" as a problem anyway | pressure, not bytes, decides memory | pressure beside the sessions that hold the memory |
| Docker Desktop's Resource Usage extension ([Docker](https://www.docker.com/blog/how-to-monitor-container-memory-and-cpu-usage-in-docker-desktop/)); k9s's `%CPU/L` ([k9s](https://k9scli.io/topics/config/)) | groups use by the unit the person started (a Compose project), heaviest found at once; k9s states use as a share of a limit | a table must be read; no verdict | group by agent session; use against capacity | the capacity is this computer's cores, with a fit |
| Grafana's pending period and keep-firing ([Grafana](https://grafana.com/docs/grafana/latest/alerting/fundamentals/alert-rule-evaluation/)) | a condition must hold before it fires and is held after it clears, so a value near the line does not flap | alarm fatigue: 85 to 99 % of hospital alarms need no action ([Joint Commission, SEA 50](https://jointcommission.org/sea_issue_50)) | hold before a change, separate lines up and down, never interrupt | a level drawn on screen, not a message sent |
| FAA ground delay programs ([FAA](https://www.faa.gov/air_traffic/publications/atpubs/foa_html/chap18_section_10.html)) | when an airport's capacity drops, departures are held at origin; planes already flying are not turned back | delays pile up when capacity is misjudged | advise on what starts next, never stop work in flight | "fits about N" for new work; sessions are never stopped |

## Problem and alternatives

**The problem, inferred from Today.** "CPU is full" is the same words at load 22 and load 104,
names no cause and gives no number to act on, so the owner cannot tell whether to start fewer
agents or which session to slow. The measured cause is not the number of agents: their programs
use almost nothing. It is the checks their subagents run at once in many worktrees.

**Ranked by what the owner gets back against its cost.** First, this slice: a verdict with its
cause and a fit, read-only, every number already read but the load average. Then the controls
spec's slices: stop leftover processes, remove merged worktrees, a build in the background.

| Way to answer "is this computer keeping up, and what do I do" | Value | Cost, and why it lost |
|---|---|---|
| Status quo: three header words | nothing to build | "full" at every load; points at rooms, not sessions |
| Activity Monitor beside Workshop | free, exact | 726 processes, `node ×78`; groups by program, not session |
| A separate Control tower destination | room for depth | another rail place; parts load from the rooms it points to |
| Atlas throttles builds by itself | no attention needed | acts on the person's work before a person has seen the verdict once |
| **Chosen: a band on Workshop, verdict, picture, fit** | the cause in 5 seconds where the rooms are | one more band to keep true (Risk 2) |

**The request, challenged.** "Too many subagents" is a symptom: subagents cost little, and their
checks cost much. So the fit counts worktrees running work, not agents. Seeing subagents still
answers the owner's question of which session runs how many, and of which model; a count alone
warns of nothing, since no count was measured to slow this Mac. Someone who presses "CPU is full"
today to find rooms presses a segment instead; the words go.

## Flow

1. When the person opens Workshop with load on, Atlas draws the band with the first sample: the
   verdict from that sample's 1-minute load average and pressure, the memory bar, and the fit from
   the 5-minute load average. The CPU segments follow with the second sample, 5 s later.
2. When the 1-minute load over the core count stays at 1.0 or more for 30 s, the verdict becomes
   Busy; at 2.5 or more for 30 s, Overloaded, and the load past the cores is drawn as a queue
   beyond the bar's end, marked `×2.9`. Memory pressure at warning makes it at least Busy, at
   critical Overloaded. It steps down one level only after 30 s under 0.8 or 2.0.
3. When it is Overloaded, the band names the heaviest session and the fit: "8 worktrees are
   running work and this computer keeps up with about 6."
4. When a Claude Code session runs subagents, its segment carries one mark per running subagent.
   When the person presses a segment, Atlas outlines that session's rooms, in either arrangement,
   and lists each running subagent: type, model, and its worktree's branch or "no worktree".
5. When the verdict is Busy or Overloaded and the heaviest session runs two or more subagents, the
   advice adds how many, since each one adds its checks to the load.
6. When a subagent waits on a long command, nothing is written, so it stays running and says how
   long it has been quiet; it ends only with its end record or its session.
7. When the read is missing (load off, a failed sample, no session list, Windows), Atlas says less:
   no verdict from a missing figure, segments named `{tool} {number}`, and the band says which.
   When the subagent files are missing or in a form Atlas does not know, the segment says
   "Subagents unknown", never an error.

## States

| State | Web | macOS app |
|---|---|---|
| Any state below | Out of scope — every app route outside the app shows the page meant for browsers (`ce69837e`); until that ships, the existing `web.title` card | see each row |
| No repository, unreadable, not a repository, Git missing | Out of scope — same | no band, as today |
| Load switched off | Out of scope — same | no band; the reads panel says `load.off` |
| Before the first sample | Out of scope — same | no band |
| First sample | Out of scope — same | the verdict, memory bar and `tower.fits`; the CPU bar empty |
| Room to spare | Out of scope — same | `tower.verdict.calm`; `tower.cpu`, `tower.memory`, `tower.fits` |
| Busy | Out of scope — same | `tower.verdict.busy`; the CPU bar full |
| Overloaded by CPU | Out of scope — same | `tower.verdict.over` in amber; the queue with `tower.times`; `tower.advice` |
| Memory pressure warning or critical | Out of scope — same | the memory bar's frame amber or red with `tower.pressure.*`; `tower.adviceMemory` |
| GPU at 90 % or more for six samples | Out of scope — same | the GPU bar in amber with `tower.gpu` |
| No agent running work | Out of scope — same | `tower.other` alone; `tower.noneRunning` instead of slots |
| Subagents running | Out of scope — same | marks on the segment; on press, `tower.subagents.title` over one `tower.subagents.row` each |
| A subagent quiet for 10 minutes or more | Out of scope — same | its row adds `tower.subagents.quiet`; still counted running |
| Busy or Overloaded, two or more subagents in the heaviest session | Out of scope — same | `tower.adviceSubagents` after the advice |
| Subagents unknown: session list off or failed, no folder, a key or status Atlas does not know | Out of scope — same | `tower.subagents.unknown` on that segment, `tower.subagents.unknownWhy` as its hint; nothing else changes |
| A sample failed | Out of scope — same | `tower.verdict.unread` and `tower.failed`; bars empty |
| No GPU figure | Out of scope — same | no GPU bar |
| Largest: 34 worktrees, 12 sessions | Out of scope — same | 12 segments; one under 2 % of the bar joins `tower.moreSessions`; inks repeat after five |
| Windows app | Out of scope — same | `tower.windows`; no bars |

## Design

`/ui-build` settles pixels; this fixes what the band holds. One row, full page width, above the
building, in both arrangements. While it shows, the page sends every session pid it shows (at most
64, record `635500f0`), in By folder too.

- **Verdict:** one word and a beacon. Amber only for Overloaded; Busy reads from the full bar.
- **CPU bar:** one cell per core, segments in session start order with their inks, then Other
  programs in grey. The heaviest has its label (`tower.top`) and `tower.sessionNever` as its hint.
  Past the last cell, a hatched queue as long as the load beyond the cores, up to three bar lengths,
  with `tower.times` at its end; while it shows, the hatching drifts slowly toward the bar.
- **Memory bar:** each session's memory in its ink over the whole memory; the frame takes
  pressure's tone. **GPU:** a thin bar when reported; it carries the header's GPU warning, which is
  dropped on purpose so the band says each fact once.
- **Subagents:** one small mark per running subagent under its session's segment, up to twelve,
  then `+{n}`; a quiet one dimmed. The press list is short: type, model, branch.
- **Slots:** one square per worktree running work; the first "fits" squares inside a line, the
  rest outside it.
- **Motion:** widths ease to each sample; a rise to Overloaded flares the beacon once, at most once
  in 10 minutes. Reduced motion: no drift, flare or easing.
- **Never:** a toast, notification, sound, modal or rail badge.

**The rules.** `r` is the 1-minute load over the core count. The first sample sets the verdict at
once: Overloaded from `r ≥ 2.5` or pressure critical, Busy from `r ≥ 1.0` or pressure warning, else
Room to spare. After that a change waits six samples: up at those lines, down only under 0.8 or
2.0, one level at a time. 1.0 is where every core is taken; 2.5 sits between the last sample where
a short task kept pace (2.33) and the first where it did not (2.86), on this one Mac. Fit
`= floor(A × 2.5 ÷ r5)`, at least 1: `r5` is the 5-minute load average over the core count, and `A`
the worktrees with 0.1 core or more under an agent, averaged over the samples of the last 5
minutes (one sample at first). The load average counts other programs too, so the fit charges
their load to the worktrees (1.3 of 8 cores when measured). Another Mac gets its own core count
and pressure; 2.5 holds there only until it is measured there (Later 3).

**Subagents** (record `67a26c36`; read with each session-list read, while Workshop is visible and
that list is on). Config homes: `~/.claude`, `CLAUDE_CONFIG_DIR` when the app sees it, and Orca's
`claude-profiles/*/home`, as Harness Improve finds them. For each listed Claude Code session, the
candidate folder is `projects/<its cwd>/<its sessionId>/subagents/`, the cwd encoded as Claude Code
2.1.332 does: every character outside `a-z`, `A-Z` and `0-9` becomes `-`, and a name over 200
characters is cut with a hash. That name is only a hint, since two folders can share it: Atlas
accepts the session only when the `cwd` recorded in its own `<sessionId>.jsonl` is the main checkout
or a worktree Git lists, as Harness Improve does, and otherwise reads nothing more. **Running:** a
`agent-<id>.meta.json` there, the session's pid alive, and no end record for that id in the
session's own `.jsonl`. An end record is a line whose record is the user's own text, beginning
`<task-notification>`, with `<task-id>` the id and `<status>` one of `completed`, `failed`,
`killed`, `stopped`; a tag quoted inside tool output is not one. **Quiet:** running, with its own
`.jsonl` unwritten for 10 minutes. **Unknown:** the list off or failed, no folder in any home, a
meta key outside the twelve measured, a meta over 64 KiB or a link, or another status value. From a
meta only `agentType`, `model` and `worktreePath` are kept; the path becomes a listed worktree's id
or "no worktree" and is dropped. `description` and every other key's value are never kept, shown,
logged or sent. The session's `.jsonl` is read on from the last offset, keeping only its `cwd`,
ids and statuses. **The warning** rides on the verdict: the measured load came from checks, and the four
`claude` programs used 0.13 core together, so a count of subagents on a calm Mac warns of nothing.

## Copy

Namespace `workStatus`, written into `messages/{en,ko,ja,zh}/workStatus.json` under `tower`. The
controls' keys under `tower.leftover`, `.remove` and `.build` belong to the controls spec.

| Key | Where it appears | English |
|---|---|---|
| `tower.label` | the band's name for a screen reader | This computer's load |
| `tower.verdict.calm` / `.busy` / `.over` / `.unread` | verdict | Room to spare / Busy / Overloaded / Not read |
| `tower.cpu` | under the CPU bar | CPU · {cores} cores |
| `tower.times` / `.timesTitle` | queue end / its title | ×{times} / {load} tasks on average over the last minute wanted {cores} cores: {times} times what the cores can run at once. |
| `tower.memory` | under the memory bar | Memory · {pressure} |
| `tower.pressure.normal` / `.warning` / `.critical` | in `tower.memory` | normal / high / critical |
| `tower.gpu` | under the GPU bar | GPU {percent}% |
| `tower.top` | the heaviest segment | {name} · CPU {cores} cores · {memory} |
| `tower.other` | the grey segment | Other programs |
| `tower.moreSessions` | small segments joined | {count, plural, one {# more session} other {# more sessions}} |
| `tower.showRooms` | a segment's title | Show {name}'s rooms |
| `tower.fits` | beside the slots | {running, plural, one {# worktree} other {# worktrees}} running work · fits about {fits} |
| `tower.noneRunning` | instead of slots | No worktree is running work |
| `tower.advice` | under the verdict, Overloaded | {running} worktrees are running work and this computer keeps up with about {fits}. {name} uses the most. Starting no more until some finish lets the rest finish sooner. |
| `tower.adviceMemory` | under the verdict, pressure high or critical | macOS reports memory pressure as {pressure}. {name} holds the most: {memory}. |
| `tower.failed` | under `.unread` | Atlas could not read this computer's load just now and tries again in 5 seconds. |
| `tower.windows` | the band on Windows | On Windows, Atlas does not read this computer's load yet, so it does not judge it. Worktrees and sessions still show. |
| `tower.about` | the band's info hint | Atlas compares the work waiting for the CPU, macOS's average over the last minute, with this computer's cores, and judges memory by macOS's own pressure level. Busy: more work than cores, or memory pressure high. Overloaded: 2.5 times the work the cores can run, or memory pressure critical. The fit is the worktrees running work times 2.5, divided by how many times over the cores the last 5 minutes ran; other programs' work counts against them too. A subagent with no worktree of its own runs inside its session's program and is counted there. |
| `tower.subagents.title` | over the press list | {count, plural, one {# subagent running} other {# subagents running}} |
| `tower.subagents.row` | one per running subagent | {type} · {model} · {where} |
| `tower.subagents.noWorktree` | `{where}` without a worktree | no worktree |
| `tower.subagents.quiet` | after a quiet row | quiet for {minutes} min |
| `tower.subagents.unknown` / `.unknownWhy` | on a segment / its hint | Subagents unknown / Atlas reads Claude Code's own subagent files, whose form is not documented. For this session they were not found or not in a form Atlas knows, so it shows none rather than guess. Nothing else is affected. |
| `tower.adviceSubagents` | after the advice | {name} is running {count} subagents, and each adds its checks to this load. |
| `tower.sessionNever` | info hint on the heaviest segment | Atlas does not stop agent sessions. To stop one, press Esc or Ctrl-C in its own window, where you can see what it was doing. |

## Edge cases

- **Zero, one, largest.** No agent: Other programs and `tower.noneRunning`. One session: one
  segment. 12 sessions over 34 worktrees: small segments join; the fit counts worktrees.
- **First run.** Load is on by default; the band comes with the first sample; nothing is stored.
- **Hangul.** A 60-character Hangul name in `tower.top` is cut at a syllable; numbers never. A
  custom subagent type in Hangul is cut the same way, at 40 characters, with control characters
  removed.
- **Subagents: zero, one, largest.** None: no marks. One: one mark. 27 in one session, as
  measured: twelve marks and `+15`, and the press list scrolls.
- **A moved, renamed or unreadable folder.** The repository states take the page; no band.
- **Two edits at once.** Nothing here writes; two Workshop windows each sample on their own.
- **Offline.** Nothing here uses the network. **Load 104 on 12 cores:** the queue stops at three bar
  lengths and says `×8.7`.

## Out of scope

- Every control: `docs/specs/2026-11-27-workshop-control-tower-controls.md`.
- Ending an agent session or a subagent: refused in record `ed30a160`; a subagent has no process.
- A subagent's `description`, prompt or conversation: agent-written text, never read into a field.
- Codex's and Gemini CLI's subagents: no file of theirs was measured.
- A warning while Workshop is hidden or on another screen: the third exception reads load only
  while it is visible (`.claude/rules/surfaces.md:100`).
- Push holds, build-folder deletion, findings from GitHub and the local model from the superseded
  spec: none is needed for "is it keeping up, and who".

## Acceptance criteria

1. **The thresholds, measured before code.** Given the owner's Mac over a working day, when a
   1-minute CPU-bound task is timed every 10 minutes beside the load, then the pull request holds
   at least 12 pairs, three over 2.5 and three under 2.0; the lines move first if the slowdown at
   2.5 is under 1.5, or if it is already 1.5 or more below 2.0. Checked: a measured print.
2. **The verdict rule.** Given sample fixtures at 0.9, 1.1, 2.4, 2.6, 2.2 and 1.9 times the cores
   and pressure normal, warning and critical, then the first sample sets its level at once; later
   each change waits six samples, steps down only under 0.8 or 2.0, one level at a time; a failed
   sample gives Not read; a value swinging across 2.5 every 10 s for 10 minutes rises at most once.
   Checked: `src/shared/lib/work-status/signals/tower.test.ts` (new).
3. **The fit.** Given samples with 8 worktrees at 0.1 core or more and a 5-minute load of 34.3 on
   12 cores, the fit is 6; with none, no fit; with one at 1.2, 25; with one sample only, it is
   computed from that sample. Checked: the same test.
4. **Subagents, planted.** Given two temporary config homes, one an Orca-style profile, and a
   listed session whose folder holds: A, running (no end record, written 5 s ago); B, ended by a
   `completed` record; C, in a long command (no end record, unwritten for 40 minutes); D, whose
   end record appears only quoted inside a tool result; E, with `description` holding
   `ATLAS_PLANTED_7f3c`; F, with a thirteenth key; and, in the other home, a folder of the same
   encoded name and session id whose file records another repository's `cwd` (`/tmp/x_y` beside
   `/tmp/x-y`) with a running subagent G; then A, C, D and E read running, C quiet for 40 minutes,
   B absent, F unknown, G nowhere; the planted string, the session id and every path are in no
   payload or log; a meta that is a link is not opened; a missing folder gives unknown and no
   error; a second read reads only the bytes added since. Checked:
   `src-tauri/src/work_status/subagents/tests.rs` (new).
5. **The picture reads, in By folder, without nagging.** Given the bridge in By folder at load 34.3
   with two sessions at 6.1 and 0.7 cores, the first running three subagents (one `opus`, one
   with no worktree), then the page sent both session pids, the band says Overloaded, the first
   segment is about half the bar and labelled with three marks, its press list shows each model
   and "no worktree", `tower.adviceSubagents` shows, the queue says `×2.9`, pressing a segment
   outlines that session's rooms, and the header shows no `header.memory`, `.cpu` or `.gpu`. With
   criterion 2's swinging fixture, no toast, dialog, notification or rail mark appears and the
   beacon flares at most once. At 1280 and 1920 px in English and Korean no text leaves the band.
   Checked: `tests/e2e/work-status-tower.spec.ts` (new); a `pnpm ui:look` capture.
6. **Nothing else new in the load read.** Given a sampled source, then `MacLoad` carries the 1- and
   5-minute load average, the count of process reads is unchanged, and a planted
   `ATLAS_PLANTED_7f3c` argument appears nowhere. Checked: `src-tauri/src/work_status/load/tests.rs`.
7. **Recovery.** When load is switched off, the band leaves and no load ask is sent; on again, it
   returns with the next sample; the Windows build shows `tower.windows`; every locale has each key
   with equal arguments. Checked: the same e2e spec, `tests/contract/messages/`.
8. **The owner's moment.** Given the owner's Mac under ordinary work, when he opens Workshop, then
   within 5 seconds he names the verdict and the session to start no more work in; the walk
   records whether he opened Activity Monitor afterwards. Checked: an installed-app walk with
   captures on the pull request.

## Risks

1. **Load lies on this hardware** (efficiency cores, a 0.25 s probe). Answer: criterion 1 recalibrates
   both ways with a 1-minute task before any code.
2. **The band is amber all day** because the owner runs at 2.9 by choice, and he stops seeing it.
   Answer: it never interrupts and flares once in 10 minutes; criterion 8 asks; the record's
   falsifier says when to move the line.
3. **Claude Code changes its subagent files** in a release, and subagents vanish or a finished one
   reads running. Answer: a key or status Atlas does not know reads "Subagents unknown", never a
   guess; criterion 4 plants each case; the fit and verdict do not depend on these files.

## Later

1. The controls spec's slices: leftover processes, merged worktrees, a build in the background.
2. Windows: CPU, memory and processes through `windows-sys`, already in the lockfile.
3. The knee measured on a second Mac, then per Mac: when someone else runs Workshop.
4. The fit handed to agents through an MCP read tool: when the owner tells an agent the fit by hand.
5. A warning on the subagent count alone: when a count is measured to slow this Mac at calm load.

## Owner question

None — whether Atlas may end a live session is decided no in record `ed30a160`, reversible by a
new record.

## Revisions

- 2026-11-27: first draft; supersedes the coordination spec of 2026-11-22.
- 2026-11-27: after an independent review ("fix"): the controls moved to their own spec; the first
  sample sets the verdict at once and the fit uses the 5-minute load average, so the band answers
  on opening; session pids are sent in both arrangements; the GPU warning moves into the band;
  `tower.about` says multiply and that other programs count; criterion 1 checks both ways; 2.5 is
  this Mac's until measured elsewhere.
- 2026-11-27: the owner asked, through the lead, to see subagents in this slice. Each session's
  running subagents, with type, model and worktree, come from Claude Code's own subagent files
  under record `67a26c36`; unknown forms read "Subagents unknown"; the warning rides on the load
  verdict, since no subagent count was measured to slow this Mac. Criterion 4 plants each case;
  the old criteria 4 and 6 fold into 5 and 6, and Later 5 now covers only a count-based warning.
- 2026-11-27: the folder name follows Claude Code 2.1.332's own encoding (every character outside
  letters and digits as `-`, long names cut with a hash), read from its binary by the Harness
  Improve review; it is a hint only, and a session counts only when the `cwd` in its own file is
  the main checkout or a listed worktree. Criterion 4 plants a colliding folder.
- 2026-12-09: superseded by `docs/specs/2026-12-09-workshop-tower.md`, which keeps the measurements,
  the verdict rule, the fit, the subagent rules and criteria 1 to 4 and 6, and drops the band,
  session inks, the hatched queue and the beacon (record `80f8a6cb`).
