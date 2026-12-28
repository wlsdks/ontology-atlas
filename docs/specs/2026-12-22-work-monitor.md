---
title: "Monitor: every session, this whole computer and every worktree, in four tabs"
doc_type: spec
status: draft
area: agents
date: 2026-12-22
decisions: [e2222feb-4a80-4c53-9a03-15a850f04bc0, 4d90ba17-4ccc-4b88-9d39-69b6b7df4c4a, d1ed501c-c3b6-41e4-9792-e973b1783d0e, e161d909-8221-4ae8-8873-0b795a8863bf, 080ffabb-faf2-47c3-863b-8bdde9b01822]
---

# Monitor: every session, this whole computer and every worktree, in four tabs

**In one minute.** The page at `/work-status` is renamed Monitor and split into four tabs, each with one question:
**Sessions** (who needs me, what is each doing, and where in the code), **Timeline** (when did the computer climb, and
whose work ran then), **Resources** (what holds cores, memory and ports now) and **Worktrees** (what is unfinished, what
is merged). CPU, memory and ports stand in the toolbar on every tab. One selected session carries across all four.

It replaces the list on a clock, the This computer panel and the name of
[the Running spec](2026-12-21-running-tab.md). These parts of that spec still hold and are not repeated here: "When the
command says nothing", "Answering a permission request", "Working right now" (which facts count as a sign of work), Flow
2 to 7 and 11, and its criteria 4, 5 and 7.

Evidence marks: **owner**; **Mac** (measured here on 2026-12-22); **readers** (simulated readers, not people); **UX**
(the UX expert's review of the approved pictures, with public sources); **ours** (judgement).

## Person and moment

A developer runs several Claude Code or Codex sessions on one Mac while doing something else. They look up with one of
four questions: does one need me, why is the Mac loud, who has this port, what is still not committed. The owner on the
shipped page, 2026-12-22: it does not look like the best that can be done, CPU, memory and ports are hard to see because
they sit at the bottom, the name is wrong, and its functions should be split into tabs; a mode like a stock chart would
be fun. Remembered for one thing: **see where in your code each agent is working, right now.**

## Today

- One list and one panel share the page (`src/views/work-status/ui/WorkStatusPage.tsx:314`, `:327`); the computer is a
  table under the list, and the title bar holds three counts (`:305`).
- Each hand (a lead or a subagent) keeps its last 8 steps (`agent_sessions/session_files/trail.rs:22`), and the first
  read of a session's file takes its last 256 KiB (`session_files/tail.rs:13`). **Mac**: 8 steps reach back 1.1 minutes
  at the median of 2,606 windows; 256 KiB reaches back 1.0 minute at the median of 300 sampled moments.
- An activity read lists at most 60 uncommitted files of a worktree (`activity.rs:34`). **Mac**: one worktree had 108,
  and 7 files were uncommitted in two worktrees where the capped lists showed 4.
- The CPU history is dropped when the page is left (`src/views/work-status/model/use-worktree-load.ts:160`).
- No code reads a port, a tracked file name for this page, or a program outside an agent, except Java. **Mac**: 23
  sockets were listening among 729 processes of this account; none belonged to a dev server.

## Patterns that already worked

| Pattern | Why it worked, how it fails | Borrowed, and what is new |
|---|---|---|
| A fixed vitals line above changing views (monitoring tools) | the figure is where the eye left it; fails as a wall of gauges | three figures only; new: each opens the tab that explains it |
| A price chart with volume, a peak tag and a crosshair | one time axis joins two facts; fails when colour says good or bad | line, tag, lower pane, crosshair; new: real commands as bands under the climb |
| A treemap of disk use | position is learned, so change is seen; fails when boxes move or cannot be told apart | one fixed place per file; new: only files a session certainly opened are lit |
| A labelled question before a stop ([confirmation dialogs](https://www.nngroup.com/articles/confirmation-dialog/)) | the button names the act; fails when asked every time | asked only for a stop, in its own row |

The first three rows are from general knowledge of such tools and are assumptions; the fourth was read by the UX expert.

## Problem and alternatives

One page answered four questions with one picture, so the picture answered none at a glance.

| Way | Gives | Why not |
|---|---|---|
| Keep the page, restyle it | no new read | the computer stays under the list; no place for ports or a chart |
| The field of files alone as the opening tab | the most striking picture | **Mac**: only 19 % of steps certainly name a tracked file, so a wait, a test or a build is invisible in it |
| **Four tabs, the list leading and the field beside it** | each question has one screen | chosen by the owner from the drawn pictures |

*Wrong if* in the owner's first week they press a light in the field daily and say they look there first: then the field
leads. Finding a leftover worktree is not this rail tile's job by name: 120 of 120 readers opened Git for it, so Git
gets a door here.

## The four tabs

**Toolbar, on every tab**: the tabs left; right, `bar.cpu`, `bar.memory`, and the ports sessions hold by number, two at
most, then `bar.more`; with none, `bar.portCount` counts the ports listed. A press opens Resources; a port number opens
its row. The last button opens What this screen reads; its switches act at once. Figures are red only when the
computer is overloaded (`signals/computer-verdict.ts`, unchanged). Choose repository stays in the title bar.
On the other three tabs a waiting session shows an amber pill in a place kept free for it: `bar.wait`, then `bar.more`.

**Sessions.** The list stands left, in the order needs you, failed, quiet, working, finished and not looked at, idle. No
headings are drawn: the word at a row's right says its state, and `group.*` names each part to a screen reader. A row:
number tile, name, one time that says what it is (`row.running`, `row.ran`, `row.finished`), the step as
written, branch and `row.uncommitted`, then its subagents as many as the Build sheet allows for the width, and the rest as a
count. The longest wait is a full card; other waits are rows with their question. **Failed** means the session ended failed, or the newest step of it and its subagents failed
and none followed for 60 s; **quiet** is judged on the same newest step. A step still running in either rules both out;
one failed step only reddens its line, and one quiet subagent says so on its own line. An opened row holds its newest steps
and files (path, read or not committed, when), each list opening to all 15 minutes, its commits, and what the shipped
detail shows.
Right, **the field**: one dot per file, grouped by folder. A dot is lit in a session's colour when that session
certainly read it, a square when the file is not committed, a glow in the last minute, a ring when the file is not
committed in two worktrees. The words name worktrees, never a conflict and never who edited: Git does not say who.
A tag names a file only within the minute after the step that opened it.

**Timeline.** A watch list left (this computer first, then sessions); a line with its area for cores or memory from raw
5 s samples; under it bands for steps of 30 s or more with their command, flags for failed steps and commits, an amber
span for a wait; below, tool uses per 20 s. This computer's area is split by session, with programs outside sessions
on top. A selected session shows its own chart and its steps at the right. The range opens at 5 minutes and widens once
to 15 when 5 are recorded; a choice by the person wins. The scale steps through 0.5, 1, 2, 4, 8 and all cores, never
below 2 for the computer or 0.5 for a session. The peak tag says the value, then every session holding a quarter or more
of it, then the command that ran; it never says one caused it. A commit stands on a session's chart only when it is alone in that worktree.

**Resources.** Two bars, cores and memory, by holder with what is free; then ports, sessions' first; then programs by
session, those under 0.1 core and 0.1 GB folded, and last the five largest programs outside sessions by name, then
`resources.rest` and `resources.system`. A program's kind comes from the closed list of `load.tool.*`: a dev server
reads Node.js, never vite, since no command line is read. **Outside sessions** covers a server a session detached, too:
it has left that session's tree, so no word says who opened it. A port or program under an agent this page does not list
is not shown, counted or hinted at; its cores and memory fall in `resources.system`. **Stop server** stands only on a
server that a shell of the session's agent started, and never on one under an Atlas conversation.

**Worktrees.** Unfinished (files not committed, or commits not merged), No changes, Merged, with Clean up merged at
Merged (`1607f967`, unchanged). A square per uncommitted file, newest brightest. The group is not called removable: the
cleanup may still keep a worktree for files the base lacks.

## Selection, address and motion

Settled with the UX expert and the designer in two rounds.

- **One selected session** is a mark on all four tabs, never a filter: totals stay whole. Sessions opens its row and the
  field shows only it; Timeline shows its chart; Resources marks its rows, bars and ports; Worktrees marks its
  worktrees and scrolls to the first. Pressing it again, Esc or This computer clears it.
- **Address**: `?view=timeline|resources|worktrees`, none for Sessions; `session=<key>`; `unit`, `span` and `at` on
  Timeline only. The key is the page registry's own counter (`k12`), never a pid, name or Claude Code's id, given once
  per app run. An unknown key, or one from before a restart, is dropped and the tab opens plain.
- **Back**: a tab change, the pill and any press that changes tab push one entry; selecting within a tab replaces it.
  The rail always opens Sessions; the last tab is not remembered.
- **Number and colour**: a session takes the lowest free number and keeps it; 1 to 5 have a hue, 6 and up are neutral,
  nobody is recoloured. A number is free 15 minutes after its session ended. A wait is amber, never a hue.

| On | Hover or focus | Press |
|---|---|---|
| Session row, tile or tag | after 150 ms the field shows only it; leaving restores | selects it |
| Lit dot, nearest within 12 px | card: path, session, read or not committed, when; the pointer may move onto it; Esc closes | selects that session and marks the file in its list |
| Unlit dot | its path | nothing |
| Folder | nothing | nothing: no hand pointer, no zoom |
| `field.seeTwice` | | the files, each with both branches; Esc closes |
| Peak tag | | holds the crosshair there; a tile in it opens that session's chart at that moment |

- **Nothing moves under the hand.** While the pointer or focus is in the list, no row is inserted, moved or resized; a new
  wait turns `list.calm` into the pill as a button, which brings the card, as does 1 s after the pointer leaves. Any answer button that appeared, moved
  or changed its request ignores presses, and repeated keys, for 500 ms. Focus goes to Deny, only when nothing else holds it.
- A command stays at least 2 s and is held while the pointer is on it. New steps wait behind `list.newSteps` when the list
  is scrolled. A light appears once and does not pulse; tags move at most once per read. The time axis holds while the
  pointer or focus is on the plot. Reduced motion: everything appears in place; the glow stays, still, because it is a fact.
- **Keyboard and speech**: both canvases are hidden from assistive technology. The opened row's file list and
  `timeline.asTable` (one row a minute) carry the same facts; the plot is one tab stop with arrow keys. Announced once,
  politely: `say.waits`, the result of the person's own act, a read that fails or returns. Never a step, time or figure.

## Flow

1. When the developer opens Monitor, Atlas shows Sessions with the toolbar figures as they arrive.
2. When a session needs them, its card opens the list, or the amber button or pill says so without moving anything.
3. When they press **Allow once**, **Deny** or **Open there**, the Running spec's rules hold unchanged. `row.seeCommits`, a
   text link after the two answers, opens the row at its commits and answers nothing.
4. When they select a session, all four tabs mark it until they clear it.
5. When they open Timeline, the lower pane fills back to 15 minutes at once where the files allow; the upper pane starts
   with the first sample and says `timeline.recordedFrom`.
6. When they press **Stop server** on a port that has it, the question opens in that row with Cancel focused: what
   stops, that the session goes on, its running step, the memory when read. Yes reaches the server the question named, however many
   reads have passed, or nothing: it sends one `SIGTERM`; the next read says
   stopped, still running, or started again, with the port number. After a stop, focus goes to the next port's row, or to
   the Ports heading when none is left; Cancel and Esc return it to the row's button.
7. When Atlas is wrong or does not know: a step whose file is not certain lights nothing; a session whose file was not read
   back 15 minutes says `field.knownFrom`; a figure not read is a word, never 0; a server of which any checked fact
   changed before the yes is not stopped, and the row says `act.changed`.

## States

The website opens no repository: every Web cell is `Out of scope — the website shows the page's header only, as today`.

| State | Web | macOS app: toolbar · tab |
|---|---|---|
| No folder, ungranted, not a repository, Git refused or missing | Out of scope — as above | no toolbar · today's stages and actions, unchanged |
| Reading | Out of scope — as above | labels without figures · Sessions: skeleton rows; field: `field.reading`; Timeline: `timeline.first` |
| First minute | Out of scope — as above | figures from the second sample, about 5 s · Timeline: a short line from its start; commits before it may stand |
| Hidden, then back | Out of scope — as above | last figures dim with their age until the first read · hidden over 10 s, steps and lights are gone and read again, `field.knownFrom` until then; Timeline: a gap, `computer.gap`, never joined |
| No session | Out of scope — as above | figures as usual · `start.none.title`, `empty.body`; field with grey squares; Timeline: this computer alone; Resources without sessions |
| One session | Out of scope — as above | as usual · no ring legend; selecting it changes nothing on the field |
| Twelve sessions | Out of scope — as above | as usual · rows of two lines, subagents as a count; hues for 1 to 5; list and watch list scroll where they do not fit |
| Waiting: one; several; pointer in the list; on another tab | Out of scope — as above | pill on the other tabs · one card; the longest as a card, others as rows; `bar.wait`; the pill |
| Failed; quiet; finished, not looked at | Out of scope — as above | unchanged · the group's row with what failed, how long quiet, or files not committed |
| Loaded | Out of scope — as above | red figures only when overloaded · Resources names the cause (`computer.cause.*`) |
| Load switched off; a failed read | Out of scope — as above | `bar.off`; last figures dim · `load.off` with `reads.turnOn`; `tower.failed`. Timeline keeps tool uses |
| Steps switched off | Out of scope — as above | unchanged · rows name programs; field: `field.stepsOff`; Timeline without bands and failure flags; tool uses stay |
| Session status switched off | Out of scope — as above | unchanged · one line with `reads.turnOn`; agents show by worktree with no wait, name, steps or tool uses |
| File names not listed; a session's file short | Out of scope — as above | unchanged · `field.failed`, the list takes the width; `field.knownFrom` |
| Largest measured, 22,162 files; beyond | Out of scope — as above | unchanged · one dot a file while the median distance is at least 3 px, else `field.manyFiles` with 2, 4 or 8 |
| Stop: asked, stopping, stopped, still running, again, changed; no Stop | Out of scope — as above | unchanged · `act.devServer.*`, `act.changed` in the row; a row that cannot be stopped has no button |
| No port; only the main checkout | Out of scope — as above | `bar.portCount` 0 · `resources.noPorts`; `trees.onlyMain` |
| Windows | Out of scope — as above | `bar.unread` · opens on Worktrees, full; the other tabs hold `platform.windows` |
| Linux | Out of scope — as above | `bar.unread` · Sessions lists agents by worktree under `platform.linux`, field with squares only; Timeline and Resources hold that line; Worktrees full |

## Copy

The strings are in `messages/{en,ko,ja,zh}/workStatus.json` and, for the Git screen's line, `atlasGit.json`
(`monitorWorktrees`). The Japanese and Chinese names were not tested with readers.

| Key | Where it appears | English |
|---|---|---|
| `navRail.workStatus`, `workStatus.title` | tile, title | Monitor |
| `workStatus.tab.*` | tabs | Sessions, Timeline, Resources, Worktrees (Chart confused 10 of 10 English readers) |
| `workStatus.bar.wait` | pill | {session} · Needs you · {age} |
| `workStatus.field.heading`, `.oneFile` | field | Files the sessions work in · One dot is one file |
| `workStatus.field.twice` | legend | Changed in two worktrees |
| `workStatus.resources.outside` | port, program | Outside sessions |
| `workStatus.act.devServer.ask` | port row | Stop the server on :{port}? |

**The rename**: label only; the route and `g w` stay. Files: the 25 keys; `README*.md`; `docs/guide/what-is-atlas.md` and
its copies in `docs-i18n/guide/{ko,ja,zh}/`; `docs/FEATURES.md`; `docs/features/` (work-status, agents, change-briefing,
app-nav-rail, app-settings-menu). A leftover is found two ways. Once, by `rg` for the old name followed by the word for
screen in ko, ja and zh (13 strings each today) and for `\bRunning\b` in the listed Markdown. For good, by a new test,
`tests/contract/copy/rail-name-in-docs.contract.test.ts`: in each language the README and the guide's list of screens name
this page exactly as `navRail.workStatus` does. It would have caught today's guides, whose three translations still use
the name before Running. No existing test does.

## New reads, as contracts

Fields, never-lists and records are in `.claude/rules/surface-exceptions-workshop.md`, built. The
safety review of 2026-12-22 is worked into R1, R4 and R7 to R9. All run only while Monitor is visible. Costs marked *measured* are **Mac**; the rest are estimates scaled from them.

| Read | Page asks → Rust answers | Limits | Never leaves Rust | Cost at 20,000 files, 12 sessions |
|---|---|---|---|---|
| **R1 Steps, 15 min** | `work_status_step_trail(since)` → `serial`; per hand: pid, subagent number, `knownSinceMs`, steps started or changed after `since`; hands gone | 15 min and 200 steps a hand (*measured* most: 133 over 226 hands), 5,000 in all, oldest first out; a cut moves `knownSinceMs`; the line masked as today, and also what the fifth exception now lists; the home folder reads `~` | tool-use ids, folders, results, message text | about 2 MB held; an answer carries changes only |
| **R2 Reading back** | none new: a session is read back until 15 min are covered: at its first reads, after every hide longer than 10 s, since the steps have left memory, and over a stretch skipped because more than 256 KiB arrived between two reads | 8 MiB a session with its subagents, given anew once every hand of it is covered back to 15 min; 2 MiB per 5 s read, always | as today | *measured*: 15 min is 1.1 MB at the median, 4.2 at the 90th percentile; 12 at the cap is 96 MB over 20 s, about 0.12 s of CPU at 837 MB/s, each time; all 12 at the rate limit without a pause would be about 0.6 % of one core (estimate) |
| **R3 Files of a step** | in R1 per step: worktree id, path in it, read or change | a tracked file named exactly by Read, Edit, Write, MultiEdit, NotebookEdit, or by `cat head tail sed nl wc grep rg` with a literal path; a leading `cd` to a literal path counts; a variable, wildcard, loop, heredoc or folder makes that step uncertain; a failed step names none; 20 a step | in these fields, a path outside a listed worktree or not tracked; the step's folder. The step's line may name any path, as today | one set lookup a path |
| **R4 The field** | `work_status_field(width, height)` → generation, files a dot, folder names with boxes, positions as 16-bit pairs; `work_status_field_names(generation, dot)` → that dot's names, 8 at most | `git ls-files -z` through the hardened runner, once per worktree with a session and for the main checkout, session or not; again when its stamp moves, at most once per worktree in 10 s; 64 worktrees; Git's output is read no further than 100,000 names; a file keeps its place while its folder holds | the whole list: the page gets the names of folders drawn, of lit files and of the dot under the pointer | *measured* 21 ms and 748 KB for 12,934 files; about 33 ms a worktree, 80 KB to the page |
| **R5 Lights** | `work_status_field_lights(generation, since)` → per dot: path, hands with read or change and time, worktrees where it is not committed | 2,000, newest first; pairs come from the full uncommitted lists, 5,000 a worktree, else that worktree is left out and said | the uncommitted list beyond the cap | a join in memory, under 5 ms |
| **R6 Uncommitted files** | `work_status_activity`, `files` up to 500 (today 60) | six activity reads a minute across all worktrees, changed ones first; `trees.read` says an old one | — | *measured* 150 ms of Git CPU at 8,000 files; about 0.4 s here, so under 4 % of one core; 12 worktrees are each read every 2 min |
| **R7 Ports** | in `work_status_load`: port, holder (a session's pid, or outside), program, and, where Stop may stand, the pid it names | listening TCP of this account's processes; one row per port and holder; under an Atlas conversation's session, no Stop; left out with no row, count or hint: an agent program's own ports, and every port under an agent program the page did not send | addresses, connected sockets, other descriptors, pids the page does not hold | *measured* 1.6 ms for 729 processes, 7,569 descriptors |
| **R8 Programs outside** | in `work_status_load`: name, count, cores, GB, 40 at most, then a rest | one usage read of every process of this account a sample; a program under an agent the page did not send is not named or in the rest, so the page's own remainder holds it; the name is the outermost app's, else the program file's, cleaned like a session name, 40 characters; same names sum | the path, arguments, folder, pid | *measured* 1.2 ms of usage and 1.6 ms of paths: with R7 about 0.1 % of one core |
| **R9 Stop one server** | the act `server_stop` (pid, second of its start, ports, session pid) → stopped, still running, port closed, port held, again, ended unchecked, unknown, or why nothing was sent | the rules below | the path and the folder | one listing, one signal |

In TypeScript these are typed in `src/shared/lib/work-status/tauri-work-status.ts` (R1, R3, R6 to R9) and a new
`tauri-work-status-field.ts` (R4, R5). R1 to R3 follow the steps switch, R7 and R8 the computer switch, R4 none: it is a
Git read like the worktree list and is described under What this screen reads. Page memory keeps 15 minutes of
load figures and the session registry across tabs and tiles. No read is stored; a Stop writes one line, below.

**What leaves memory, in Rust and on the page.** Steps go when their switch goes off, on a repository change and 10 s after
the page hides; `useStepTrail` clears its hands at the same three moments. A new conversation in the same process
replaces the old one's steps. File names and the last load sample
go 10 s after the last ask. A load sample belongs to its ask: it is dropped when the repository or the set of sent pids
changes. A Rust type that holds a name, a path or a line prints none of it in `Debug`.

**R9, which server may be stopped.** Node.js, Python or Java under a session the page sent, listening on that port. The
agent's direct child on the way down to it must be a shell; without one it is taken for the agent's own tool server and
has no Stop. In one session the topmost listening process on the port is the one offered; when that is unclear, none is.

**R9, the offer.** The page names the server as its question drew it: pid, second of its start, ports and session. Rust
makes the offer only when a fresh listing shows a server that may be stopped and agrees with all of it, and holds what that
listing showed. An offer answers one press.

**R9, right before the signal.** One fresh listing must show all of this, or nothing is sent and the answer says why:
the same start time in microseconds, user, direct parent, kernel name and working folder; the same nearest session the page
sent, by pid and start, in a worktree of this repository; still listening on the port the question named; not an agent
program, an ACP adapter, Atlas or an ancestor of Atlas. Between that look and the signal macOS could still give the number
to a new process; the window is a few instructions, and `ed30a160` accepts it.

**R9, the log.** The act writes its line to `<app data>/acts.log` before that look, with time, program and up to eight
ports, and a second one with the result; no path or pid. `server-stop.log` of an older Atlas stays, unread.

**What this changes in older rules.** TW-12 and TW-14 of [the tower spec](2026-12-09-workshop-tower.md) are changed, not
unchanged. The server the question named replaces the generation, because a list drawn anew every 5 s would refuse every yes given to
an older question, or pass it to another row. TW-14 also gains the shell rule, since stopping an agent's own tool server
breaks the session, the wider checks and the row per holder; and its limit of one socket listing per process under a listed
agent goes, since R7 lists every process of this account. The process key of pull request #4888 is made for an act only from
a child Atlas spawned; an act may now also take one built from an offer's pid and start time, in the Stop command alone.

## Build sheet

The product designer's section. Pictures: files named `<tab>-<state>-<width>.png`, which the lead attaches to the pull request; the picture wins over a sentence here on arrangement, this sheet wins on values. All px are layout px. Widths: S = under 1200, M = 1200 to 1800, W = over 1800 (2400 is W under the shipped `.topology-ui-scale` zoom 1.1, so 2182 px wide; the title bar does not scale in the app, though it does in the pictures). Values marked "sample" in Data below are not read today.

**Frame.** `PageHeaderBar` with the `panes` frame: title row 44, toolbar row 48, bottom line `--color-divider`. `TabBar placement="toolbar"`, `text-body-lg`, count after Sessions in `text-body` `--color-text-tertiary`. Page ground `--color-panel`. The text edge stands at the frame's gutter: 20 + 20 px from the rail at S and M, 66 at W.
**Vitals** (right end of the toolbar, same place on every tab): label `text-body` tertiary, figure `text-display` weight 560 primary, unit `text-body` tertiary; gap 7 inside, 26 between (18 at S). Meter 126 x 16 for CPU (216 at W), 112 x 16 for memory (192 at W), radius 3, one cell a core or 4 GB, 1 px seams, empty cells `--color-border-strong`; no meter under 1400 px or on Resources, no unit under 1400. Ports in code type, two then `+n` (one under 1400). Overloaded: figure and word in `--workshop-act-text`. Off or unread: the words of `bar.off` / `bar.unread`, no figure. CPU and memory are one button to Resources; each port number is its own, to its row there.
**Reads button**: the shipped `IconButton` (SlidersHorizontal, 28 px, tone muted), last in the toolbar; its panel opens with `right-0` instead of `left-0`. No other change to it.
**Waiting pill** (tabs other than Sessions, 14 px after the tabs): height 32, radius card, padding 7 left 12 right, gap 8, ground `--color-amber-source-a12`, ink `--color-status-warning`; tile, name (max 120, 84 at S), "Needs you" at 560, age. More than one wait: `+n` after the age. Pictures `chart-waiting-1440`, `-1040`.
**Tile** (the session's number, on every tab): 18 x 18 (16 in legends, plates and under bars), radius chip, 11.5/650, ink `--color-panel` on the session's colour; inverted (ink = colour, ground `--color-canvas`) only inside a coloured area. From 6 up the colour is `--work-session-more`.

**Colours.** Existing: board `--color-panel`; plates, slabs, popovers `--color-elevated`; second plate and empty bar = elevated + `--color-overlay-2` (#292927); small buttons, peak plates, time pill = elevated + `--color-overlay-3` (#323230); lines `--color-divider`; popover edge `--color-border-strong`; waiting card `--color-amber-source-a12` over panel with a 1 px `--color-amber-source-a42` line; failed text `--workshop-act-text`, failed chip ground `--color-danger-a12`. New, in `app/styles/work-status-tokens.css`; contrast is measured on panel / elevated / second plate:

| Token | Value | Role | Contrast |
|---|---|---|---|
| `--work-session-1` (today #79b6ff) | #3394c0 | session 1 | 5.5 / 5.0 / 4.3 |
| `--work-session-2` | #7edac8 | session 2 | 11.4 / 10.5 / 8.8 |
| `--work-session-3` | #8b69ff | session 3 | 5.0 / 4.6 / 3.9 |
| `--work-session-4` | #da8efb | session 4 | 8.3 / 7.6 / 6.4 |
| `--work-session-5` | #dfe3ff | session 5 | 14.8 / 13.6 / 11.5 |
| `--work-session-more` | #cfcdc6 | sessions 6 and up | 11.8 / 10.8 / 9.2 |
| `--work-unheld-body` | #65635d | programs outside sessions inside a bar, with primary text on it (5.4) | 3.1 / 2.9 / 2.4 |
| `--work-field-dot` | secondary at 45 % | a file nobody touched | 3.3 / 3.3 / 3.1 on the inner plate |

`--work-unheld` (exists, #8d8b84) is the tile, meter and area of programs outside sessions. These hues are marks, tiles, areas and bars, never text. `docs/DESIGN-SYSTEM.md` says bars are neutral plus one indigo: this page needs a written exception there, reason "a hue here is a session's identity and every hue also carries its number".
**Who gets which colour.** A session takes the lowest free number when Atlas first sees it (at start: by start time) and keeps it. 1 to 5 have a hue, 6 and up are neutral; nobody is recoloured or promoted when others start or end. A number is free again when its session has ended and its last mark is older than 15 minutes. Kept in memory. Amber means "needs you" and is never a session's colour.

**Sessions, list.** Pane width 344 S, 400 M, 500 W; scrolls alone, shipped 22 px edge mask. First line 36 high: `list.calm` in secondary. Order: needs you (longest first), failed, quiet, working, finished and unseen, idle; inside a group by number. No group headings: the right-hand word says it.
- Row: padding 12 top, 10 bottom, 12 sides; radius panel; tile, then name `text-body-lg` 560 primary at x + 26, state right. Line 2 (+25) the command, `font-mono text-body` primary, whole arguments, middle folders folded, the file kept. Line 3 (+22) branch `font-mono` tertiary, and right a 7 px square with "n uncommitted" in label size. Subagents: 22 px rows, type 114 wide tertiary, step secondary, label size, at most 3 (5 at W). Air above and below 12 M, 20 W, 0 S; 6 while a wait shows. Line between rows `--color-divider`.
- State word: running = chip 22 high, radius chip, session colour at 20 %, 10 x 4 bar plus "Running 4 min" label 560 primary; else `row.ran` tertiary; failed = `--color-danger-a12` chip, `--workshop-act-text`; quiet = overlay-3 chip, primary; finished secondary; idle tertiary. A session is failed only when its newest step failed and no step followed for 60 s; until then only that step's line is red. Failed and quiet are judged on the newest step of the session or of any of its subagents, and a running step of either rules both out.
- Over 5 sessions: name in `text-body`, two lines, row 48 to 64 = (pane height - 230) / (n - 1).
- Waiting card: 206 high (186 when the command takes one line), radius panel, padding 12; tile and name, "Needs you 4 min" right in warning ink; question `text-title` at +46; command code body, up to two lines, broken at spaces and slashes; consequence `text-body` secondary; buttons 32 high at +156, gap 8: Allow once (primary), Deny (overlay-3), then the commits as a text button. Only the longest wait is a card; each other wait is a 64 px row on the same amber with its question, no border.
- A wait that starts while the pointer or focus is in the list: the 36 px line becomes the pill as a button (`sessions-wait-arriving-1440`); no row moves. It becomes the card on press or 1 s after the pointer leaves. An answer button ignores presses for its first 500 ms.
- Opened row: ground elevated; newest 5 steps (time 50 wide, line, duration), then a key line "uncommitted n / read n" with the marks, 5 uncommitted and 3 read files newest first (10 in all with one session), "n more" as a text button. Rows 22 high, label size. One session alone is open.
**Sessions, field.** x = pane + 12, y = 42, right and bottom margin 12: 588 x 574 at 1040, 932 x 754 at 1440, 1220 x 971 at 1728, 1548 x 1218 at 2400.
- Layout, in Rust beside the tracked-file list: squarified treemap over file counts. Root folders under 1.1 % of files pool into Other. Second folders under 0.35 % pool as loose files. A folder is a leaf under 1.7 % or at depth 4 (under 1,200 files: under 5 % or 14 files). Root plate: inset 4, radius card, name 24 px tall when the plate is over 44. Second plate: inset 2, radius micro, name 17 px when it fits and the plate is over 46.
- Leaf grid: columns = round(sqrt(n x w / h)); pitch = w / columns by h / rows; dot radius = 22 % of the pitch between 0.6 and 1.8 (3.5 under 1,200 files). One dot is one file while the median pitch is at least 3 px, else 2, 4, 8 files, and the heading says so. Measured, 12,943 files, one file a dot: median pitch 3.3 at 1040, 5.4 at 1440, 7.4 at 1728, 9.9 at 2400; at 1040 5 % of dots are closer than 2.0.
- Places hold: each file keeps a slot; a deleted file leaves a hole; a new file takes the first hole or one of the 6 % spare slots kept per leaf; a rename keeps its slot; a full leaf repacks alone. Plates freeze until a root or second folder appears or goes, or one drifts more than 10 %, or the page opens anew. A resize recomputes coordinates, never order.
- Light: s = pitch / 7.2 held between 0.8 and 1.25. Read = disc radius 2.5 s; uncommitted = square 6.2 s, radius 1; newest session's colour, full strength at any age. Within 60 s: a halo of radius (11 + 7 g) x sqrt(clamp(pitch / 7, 1, 2)), the colour at 70 % to 24 % at 40 % of the radius to 0, and a white core of 1.3 s at 75 %. Changed in two worktrees: ring radius 5.6 s, 1.5 px, primary. While someone waits, marks drop to 84 % (the lowest that keeps all five hues over 3:1; session 3 is 3.1) and halos to 45 %.
- Current file's tag: 28 high, radius card, `--color-canvas` ground, 1 px edge in the colour at 70 %, tile, file name in code body, 2 px lead to the dot. Only for a file opened within the last minute, since a step's files are known only once it ended; else the tile alone, 18 px, 2 px canvas ring. The tag never leaves its second folder: try dy -14, 12, -40, 24, -52, 38, -66 to the right (15 px off), left, then clamped; least overlap with names and tags wins; the name is cut in the middle down to 12 characters, then only the tile. A waiting or selected session's tile has a second 2 px ring, amber or its colour. Over 5 sessions: names for the 5 newest.
- Legend, 28 px row: heading 560 primary (with one session selected or hovered it names that session); unit and window tertiary; right: tiles of the sessions on the field (`6+` once for the neutrals) and "session number", the three marks, the ring and a 24 px button to the shared files. When it does not fit it drops, in order: the window, the unit (never while a dot is several files), the ring's words, the heading.
**Sessions, pointer and keys.** Row hover: ground elevated, after 150 ms only its lights stay. Press, Enter: selects; again or Esc clears. Lit dot (nearest within 12 px): 18 px ring `--color-indigo-focus-ring`, card 380 wide (path 46 characters, then one row per session: tile, state, when), `Surface motion="overlay"`, elevated, border-strong, `--shadow-elevation-2`. Unlit dot: a one-line tooltip. Plates: nothing, arrow pointer. Canvas is `aria-hidden`; the opened row's files are its keyboard form, and focus on a file rings its dot. Shared files: 400 wide popover, 46 px rows, path then both sessions with their branches.

**Timeline** (pictures `chart-*`). Watch list 236 S, 288 M, 360 W; rows 104 (120 W): name, 31 px line of 15 minutes on this computer's scale, cores and GB; under 80 px a row is name and cores. Selected: elevated, radius panel. Plot x = list + 24, y = 104, right axis 60. Upper pane 65 % (50 % for one session), command lanes 24 each with 10 px bars, then tool uses per 20 s, then 40 for the time axis.
- Top of scale: first of 2, 4, 8, 18 (one session from 0.5; memory 1 to 64, doubling) at or above 1.02 x the high. Ticks at 6, 12, 18, else half and top; `--color-divider`, labels tertiary label size, hidden within 17 px of the now label. Time labels: 4 at 15 minutes, 6 at 5; hidden within 66 px of the crosshair's.
- Areas stack by number in full colour with a 1 px `--color-panel` seam; outside programs on top, `--work-unheld` at 30 %; total 2 px primary. One session: area at 34 %, line 2 px. A numbered tile (inverted) sits in each area at its thickest place when that is 20 px over a 20 px width. Now: 2-4 dashed line and a 22 px label in the line's colour.
- Peak plate: button 28 high, radius card, at most 4 (3 for one session), 40 px over its point, then 16 and 32 higher; anchored at 50, 85, 15, 100, 0 %; never over the line, another plate or the edge. Text: value ("High" on the highest), then every session holding a quarter or more with its cores, the command right after the session that ran it; nobody is named when no session held a quarter. The command goes first, then the plate; the high always stays, at least as a figure. A peak is over 30 % of the high and 2.5 cores (0.3 for one session), the highest within 9 % of the span.
- Lanes: commands of 30 s or more, the 4 longest; the command, up to 52 characters (40 at S), right of the bar when it fits, else left; its whole text in the tooltip. Bins 1.5 px apart, top rounded up to tens. Failures: 8 px diamond `--color-status-danger`, only for one session. Commits: 2 px mark.
- Crosshair (pointer or focus): 3-3 dashed, plates hide, card 264 wide (time, total, up to 5 sessions over 0.05, outside programs, tool uses), time pill on the axis; time stands still until it leaves. Arrow one sample, Shift+arrow one minute, Home, End, Esc. The figure's accessible name is `timeline.summary`. "As a table" swaps the plot for 32 px rows, one a minute.
- One session at M and W adds its steps: 320 (460 W), 26 px rows, on elevated. Not recorded: 9 px hatch at 5 % and the words; never a line across a gap.
**Resources.** Bars full width, 44 S, 72 M, 168 W, radius card, ground second plate; segments by number, then `--work-unheld-body`, 1 px panel seams; ruler ticks 6 and 12 high from the bottom edge (x 1.5 at W), one a core or 1 GB, strong every 6 cores or 8 GB. Heading `text-body-lg` 560, 30 above.
- Label by the segment's own width: 170 or more, tile, name and figure; 32 or more at M and W, tile over figure; 28 or more, tile (with the figure beside it at S from 59); thinner, a 16 px tile under the slice, 20 px apart at least. The 20 px under each bar are always reserved. Free: `resources.freeCores` or `.freeMemory` when 90 px wide.
- Ports: slab 400 S, 536 M, 736 W, as tall as its rows (64, 72 W): 42 x 36 socket outlined in the session's colour, port code 16/24 560, kind, tile and name (tile only at S), Stop server 28 high. Outside sessions: port and name, no button. Stop: the row itself becomes the question (`resources-stop-question-1440`), text in two label-size lines (what ends, that the session goes on and may start it again; the short form at S), focus on Cancel, danger button outlined; stopping: button disabled at 55 %; done, failed and started-again rows keep the port in front of the words; no other row moves.
- Programs: name 196 S, 258 M, 340 W, then cores and GB (56 each), then programs of 0.1 core or 0.1 GB and more, up to 3 (1 at S), small ones as a count; at W the running command stands over them. Rows 34 S, 40 M (32 over 5 sessions), 60 W. Sessions under 0.1 and 0.1 share one row of tiles. Then the 5 largest readable programs outside sessions by GB, "n more", and `resources.system`, rows 28 S, 32 M, 44 W.
**Worktrees.** Rows 64 or more, radius panel, elevated when files are uncommitted; branch code 14.5, sessions under it; files as 7 px squares, pitch 11, up to 3 lines; count right. Groups `trees.unfinished`, `trees.unchanged`, `trees.merged` with the shipped clean-up button.
**One selection on four tabs**: list row and chart row elevated; Resources: its rows on elevated; Worktrees: a 1 px line in its colour. Focus everywhere `ring-2 ring-inset ring-[var(--color-indigo-focus-ring)]`; disabled `CONTROL_DISABLED_CLASS`; hover on rows elevated, on small buttons one overlay step.
**Off, none, unread**: `sessions-none`, `sessions-steps-off`, `chart-off`, `resources-off`, `resources-none`, `worktrees-none`: title and one line at the content's start, one button when it is a switch (`EmptyState align="left"` with `border-0 bg-transparent p-0`). A figure not read is a word, never 0.

**Canvas and DOM.** Canvas: the field (two layers), chart plot, watch lines, sockets, worktree squares. DOM: every word, tile, tag, plate and button. Field layer 1, plates and grey dots, is painted on size, tree or quiet-folder change only; layer 2, lights, when a light changes and per frame only while a halo rises or falls (1.44 s) or goes out (0.6 s). No standing frame loop. Measured headless with 12,943 dots and 336 lights, read back after painting. WebKit: the whole field in 5 to 7 ms at every width, layout 3 to 4 ms. Chromium: 11 to 16 ms, the lights alone 3 ms at 1440 and 6 ms at 2400. One arc and fill per dot is 3 times faster in WebKit than one path for all (4 ms against 12). Memory 11 MB a layer at 1440, 35 MB at 2400. Not measured inside the app. Canvas text and token reads go through `rootFontPx()` and one cached CSS read.
**Motion.** A light: halo to 1.5 in `--motion-settle`, to 1 over `--motion-choreography`, holds to 60 s, out over `--motion-expressive`. A tag cross-fades to its new file in `--motion-fast`, at most once per 5 s read, never while the pointer is in the field; it does not travel. Quiet folder: `--motion-settle`, once. Rows change place with `useRowMotion` (settle), all together 1 s after the pointer leaves. Hover filter `--motion-base`; popovers `Surface`; opened row and card `usePanelPresence`; tab underline as shipped. Figures, bars, areas, bins and clocks never animate. Reduced motion: every change is instant; halos stay as still marks for their minute.
**Data.** Read today: sessions, waits, steps, uncommitted files, load per session, worktrees. New reads the pictures assume: 15 minutes of steps in memory, tracked file names, ports, programs outside sessions. Sample in the pictures: the waits' text, ports, sizes and counts of the outside programs, the failed, quiet and finished rows.

## Edge cases

- **Zero, one, most**: the States table. 200 steps in a minute: the oldest leave and `field.knownFrom` moves.
- **A renamed, moved or deleted file**: its step lights the name Git tracks now, else nothing. A new file is a dot once the
  activity read names it (`field.newFile`); a new folder that is a repository of its own is one dot.
- **A worktree removed while selected**: its rows leave with the next read; the selection stays on the session.
- **Two sessions in one worktree**: uncommitted files belong to neither and their squares are grey. A file two sessions read
  takes the newest one's colour; its card names both.
- **The repository changes**: the registry, history, selection and address are cleared, and every held step, in Rust too.
- **A new conversation in the same process**: its steps replace the old one's; none of the old ones shows under it.
- **The same port on two addresses**: one row for one holder; two holders give two rows, each with its own Stop or none. **A name in Hangul, or over 60 characters**: cut whole, as today.
- **Offline**: nothing here uses the network except Clean up merged, whose words stand. **1040 x 720**: figures stay, bars go.

## Out of scope

- **Ending an agent, stopping a program outside sessions, agents of other repositories, deleting build folders**: the owner
  did not approve them on 2026-12-22. A port or program under an agent of another repository is left out for the same reason.
- **Candles**: a 5 s sample is already a mean; the lead chose the line. **Terminals, leftover processes**: their own specs.
- **Which file a script or test touched**: it would be a guess.
- **A name for macOS services such as AirPlay**: the read knows the program (ControlCenter), not the service.

## Acceptance criteria

New e2e specs stand on `tests/e2e/work-status-bridge.ts`.

1. **A press never answers what the person did not see.** Given the pointer on session 2, when session 5 starts to wait, then no
   row moves, the pill shows in the list's first line, and a press at that point sends no answer; given the card just appeared, moved or
   changed its request, a press or held Enter within 500 ms sends nothing and one at 600 ms sends once. Checked:
   `tests/e2e/monitor-sessions.spec.ts`.
2. **One session across four tabs, and Back returns.** Given session 2 selected, each tab marks it and totals do not change; Back
   from Resources returns to Timeline with the same session and moment; no address holds a pid, name or session id; an
   unknown key opens plain. After 7 sessions come and go nobody is recoloured. Checked: `tests/e2e/monitor-tabs.spec.ts`,
   `src/shared/lib/work-status/signals/session-registry.test.ts`.
3. **Not read is never zero, and speech is spare.** Each row of the States table, stubbed, shows its words; no `0.0`, empty bar or line stands for a
   switched-off, failed, first or non-macOS read; a wait, the person's own result and a failed read are each announced once, no step, time or
   figure ever; a session whose subagent runs a step is neither failed nor quiet; the rename has no leftover. Checked: `tests/e2e/monitor-states.spec.ts`,
   `rail-name-in-docs.contract.test.ts`.
4. **Fifteen minutes, bounded and private.** Given a 60 MB session file, reading back takes 8 MiB at most, 2 MiB a read, and
   `knownSinceMs` is the oldest step kept; step 201 pushes out the oldest; planted markers in a result, message, Write
   content, `API_TOKEN=` and each form the fifth exception masks reach no payload, and the home folder reads `~`; a stretch of over
   256 KiB between two reads is read back, and a session covered to 15 minutes may read back 8 MiB again; a new conversation in the
   same process shows none of the old one's steps;
   with the switch off, after a repository change or 10 s after the page hides, neither Rust nor the page holds a step, and
   a return reads the 15 minutes again. Checked: tests under `src-tauri/src/work_status/agent_sessions/session_files/`,
   `src-tauri/src/work_status/command_line/tests.rs`, `src/views/work-status/model/use-step-trail.test.tsx`.
5. **The field says only what is certain.** Given a planted repository with two worktrees, `cat a.ts` lights `a.ts`; `cat $F`,
   `grep x src/`, a loop and a failed step light nothing; 7 files uncommitted in both give 7 rings though each list has
   over 60; 20,000 names lay out in under 50 ms and the page never receives an unlit file's name unasked. Checked:
   `src-tauri/src/work_status/field/tests.rs`, `tests/e2e/monitor-field.spec.ts`.
6. **The chart invents nothing.** Given a hidden stretch, a failed sample and a first minute, the line breaks there; given two
   sessions at 7.8 and 7.7 cores at the peak, the tag names both; the table holds the plot's values. Checked:
   `src/views/work-status/ui/timeline/timeline-series.test.ts`, `tests/e2e/monitor-timeline.spec.ts`.
7. **Ports, names and one stop.** Given stand-ins on TCP ports, one under a session and one outside, both show, the outside one
   by name with no Stop; one under an agent the page did not send is in no row, count or name; one under an Atlas conversation
   and one its agent started without a shell show with no Stop; two sessions on one port give two rows; a UDP, Unix or
   connected socket shows nothing; a planted argument and path reach no payload or log. A yes given three samples later sends
   one `SIGTERM` to the process its question named, or none. The signal recorder stays empty when each checked fact changes
   alone, with agent > zsh > npm > sh > vite where zsh has ended, and with a start that differs only in microseconds. The log
   line comes before the signal; focus then lands on the next port's row.
   Checked: `src-tauri/src/work_status/load/tests.rs`, `.../process_signal/tests.rs`, `.../dev_server_stop`, `tests/e2e/monitor-resources.spec.ts`.
8. **The owner's moment, and recovery.** In the installed app, with real sessions, the owner says within five seconds who needs them,
   and finds who holds a port and what is not committed without a terminal. Five developers see Sessions for five seconds;
   four say a blue square is session 1's file, not committed. A stopped server is started again by its session and shows.
   Over 10 minutes the reads cost at most 1 % of one core, Git at most 4 %, and nothing is read while hidden. Checked: a walk
   recorded in the pull request.

## What leaves the code

- With the frame and the list: `src/views/work-status/ui/clock/`, `signals/clock-lanes.ts`, `src/widgets/workshop-tower/`
  (and its line in the `paths:` of `surface-exceptions-workshop.md`, or its glob test fails),
  the title bar's counts and their keys (`head.*`, `clock.*`, `computer.*` that no tab reads), and the
  tower spec's unread keys for the clock and rooms (`axis`, `foot`, `path`, `roster`, `tower.pressure`).
- With the timeline: `signals/cpu-history.ts`, replaced by one history of load figures. At the close the copy file, the clock's and rooms' keys, the `--work-run-*` tokens and the fit estimate went too.
- Not used: `SessionTally` and `--measure-tally-cell`, which `feat/needs-input-layout` deletes.

## Build order

What is built, in this order; files, types and checks per slice are in the lead's slice plan, on the pull request.

1. **Contract**: every new type, command and sample answer, as stubs.
2. **Rust, beside the page**: steps for 15 minutes with their files; the field with its lights; load with ports, outside
   programs and Stop. Steps merge before the field.
3. **Frame**: four tabs, toolbar, address, session registry, Worktrees.
4. **List**: Sessions with the safe wait and the opened row.
5. **Field, Timeline and Resources** on the page, after the list, in any order.
6. **Rename**: once `feat/needs-input-layout` is on `main`.
7. **Close**: Git's line to Worktrees, dead keys, the exceptions as built, the walk.

## Risks

1. **The field is admired and not used.** Readers rated it 3 of 5 for effort, and all three who saw twelve sessions first took
   the neutral ones for idle. In the field's slice: colour is named in the legend, hovering
   a row leaves one session's lights, the list leads. Probe: criterion 8's five seconds, then what the owner presses.
2. **A yes given to the wrong request.** A card arrives where a row was. In the list's slice: criterion 1. Probe: any answer undone within 10 minutes.
3. **The monitor becomes the load.** Twelve worktrees at 20,000 files. In the Rust slices: caps, deltas, six Git reads a minute.
   Probe: criterion 8's 10 minutes; over the line, the beat slows before any fact leaves.

## Later

1. **The diff of a file not committed**: a new read of file text in a worktree that is not open. Next: readers asked for it in
   all ten readings.
2. **A server its session detached, linked and stoppable**: next if the owner finds one under Outside sessions.
3. **Pause the screen**: next when a person asks; the reads panel already stops each read.
4. **Agents of other repositories, with the ports and programs under them; ending an agent**: next with the owner's yes.
5. **A yes that says more** (`git reset`, `rm`): the Running spec's Later stands.

## Owner question

None. Three calls of ours can be undone by a line in Revisions: Timeline as the English word for the owner's chart, Merged in
place of the picture's "can be removed", and one number from which colour stops (six).

## Revisions

- 2026-12-22: first draft, on the owner's approval of the drawn direction, the name, 15 minutes of steps, and programs and
  ports outside sessions. Selection, address, holding and keyboard rules settled in two rounds with the UX expert.
- 2026-12-22: after the slice plan: the field lists the main checkout with no session at work; a port under an agent the page
  did not send shows as outside with no Stop (`080ffabb`, the lead's decision); `resources.system` no longer claims to be only
  macOS and other accounts, since sessions of other repositories are in it; Build order points to what is built.
- 2026-12-22: after an independent safety review, on the lead's rulings: a port or program under an agent the page did not send
  is left out, which reverses that part of the line above; Stop goes by an offer number, only for a server a shell started,
  after one fresh check of every fact, with a log line; TW-12 and TW-14 are changed; the page clears its steps as Rust does;
  a return after 10 s hidden reads the 15 minutes again; two more secret forms are masked. `resources.noPorts` and
  `load.status` were reworded, because a left-out port and the log made them untrue.
- 2026-12-22: after the review of the built steps slice: a skipped stretch is read back too, and a covered session gets its
  8 MiB again, at the same 2 MiB a read; a repository change clears the steps in Rust as well; a new conversation in the same
  process replaces the old steps; the masked forms are listed in the fifth exception.
- 2026-12-22: built. What differs from the text above, each found while building: a step's files are known only when it ended,
  so a tag names a file for a minute after and never while its step runs; the toolbar's bars and second port start at
  1400 px, since the tabs and the pill need the room under it; a session pressed in a peak plate keeps the unit and span and
  adds no Back step, as any choice within a tab; ports and names outside sessions leave the page 10 s after a hide; an agent
  whose steps are not read is not called quiet for its age; `field.leftOut` says how many worktrees are not drawn in full, and
  a load read that comes back is spoken. The copy file is deleted: its words are in the messages. Not checked here: criterion
  8, which is a walk in the installed app, and the cost figures inside the app.
- 2026-12-22: after the build: a session or subagent that ended keeps its steps and lights until they are 15 minutes old, where
  they left with it; only a step whose end was never read goes. Linux is told by the snapshot, so its words stand with load
  switched off too. Load answers no longer carry sums by worktree, programs outside by kind, or the 5-minute average, which
  no tab read; a working folder is read only for a server that may be stopped and its session.
- 2026-12-22: ports read apart, on the owner's word. A port of a Node.js or Python program names its script, its folder and
  whose it is, out of the one read the decision `f3b4bb8a` allows; a port under an agent the page does not list shows
  without its name (`05d8f261`). This replaces "never vite" and "not shown, counted or hinted at" under Resources for ports.
- 2026-12-22: after a day on real work: the processor time of a program that ended between two samples counts for the program
  that ran it; the five programs named outside sessions are the largest by cores or memory.
- 2026-12-23: after a designer's pass over the built page. A dot of the field was 1.3 to 1.6:1 and had three sizes: it is now
  3.1:1 or more and one radius, by the field's closest neighbours. The dimmer dot of a quiet folder is gone, since no legend
  said what it meant. With no session, what is left behind stands in place of the list and the field. Timeline begins at the
  first reading in place of a hatched area before it, and Resources names what no program covers first when that is most.
- 2026-12-24: R9 is the act `server_stop`. The offer numbers of each sample, their limits and the stop's own log are gone: the
  page names the server its question was drawn from, pid and start included, and Rust reads it anew before it makes the offer
  and again before it signals.
- 2026-12-24: after a review of R9, a server that closes its port and goes on running, as one that waits for its last visitor,
  is told apart from one that still listens and from a port another program holds. The offer applies the row's rule that a
  server shares no port in its session, and "started again" needs a listener that was not there before the signal.
- 2026-12-24: a person at work saw 42 files here and 50 on Git's badge at one moment. The activity read now lists each new
  file by itself, a rename as one file and a changed submodule, as the badge does. A folder of 50,000 new files costs one
  read 116 ms in place of 17, and 50 submodules 540 ms in place of 80; a worktree is read every 10 seconds at most.
- 2026-12-28: the frame of tabs is gone: `docs/specs/2026-12-24-start-work.md` › Revisions, that day. R4 and R5, the field
  and its lights, had no screen since Work took the place of Sessions, so their commands, their Git read and the page's
  drawing are deleted.
