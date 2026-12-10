---
title: "Workshop: the control tower"
doc_type: spec
status: draft
area: git
date: 2026-12-09
decisions: [80f8a6cb-044e-4849-a0f5-fb7972d69ea1]
supersedes: [docs/specs/2026-11-27-workshop-control-tower.md, docs/specs/2026-11-25-workshop-sessions-view.md]
---

# Workshop: the control tower

**In one minute.** Workshop (`/work-status`) becomes one screen where this computer and every
agent session share one hour axis: the computer is the first row, each agent a row under it, its
subagents under the agent, and the right edge of every row is now. Every figure stands against its
capacity, limit or unit, and only amber (watch) and red (act) are coloured, each beside a word and
a number. A row opens a space: the Agent space, This computer, or Worktrees; ⌘Esc returns to the
same row. Two acts, each one press and one question in place, return memory: stop leftover
processes, and stop one agent's dev server. Atlas never ends a session. Three rounds ship it
(slices TW-1 to TW-14 and TW-18 below); Round 4, terminals inside the Agent space, belongs to
`docs/specs/2026-12-01-workshop-terminals.md`.

This spec supersedes the 2026-11-27 tower band and the 2026-11-25 By session view, and amends
`docs/specs/2026-11-27-workshop-control-tower-controls.md` (its slice 2 is TW-12 and TW-13; its
slices 3 and 4 move to Later; the dev-server stop comes from its Later 4). Record:
`docs/records/decisions/2026-12-09-workshop-control-tower-rebuilt-80f8a6cb-044e-4849-a0f5-fb7972d69ea1.md`.
Exceptions: the third, fifth and ninth in `.claude/rules/surface-exceptions-workshop.md`.

## Person and moment

The owner runs 3 to 12 coding agents (Claude Code, Codex) in worktrees of one repository on one
Mac, and looks at Workshop for a few seconds at a time. On 2026-12-09 he asked for Workshop to be
rebuilt as the control tower: show the computer's load, be the space where work is seen happening,
give entry into spaces and detail views, and make every function measurable; the same day he left
the open calls to the lead and asked for the design to be improved (his words are quoted in the
record). He asks four questions, in this order:

1. **Is this computer keeping up?** How full are the cores and memory, is work queueing, and how
   many more worktrees fit.
2. **Who is using it?** Which session, which subagents, which models, which programs and ports.
3. **Who needs me right now?** Who waits, for how long, and which subagent went quiet.
4. **What can I do with one press?** What returns memory, and how much.

Someone learning agents runs one or two and needs only question 1 and the wait; someone without
agents sees the computer row and the worktrees where work could start (the empty state). What was
observed: the captures of today's screen (`today-folder-1512.png`, `today-folder-1040.png`,
`today-session-1512.png`) and the round-3 pictures (`r3-tower-*`, `r3-agent-normal-*`,
`r3-machine-normal-*`, `r3-entry-storyboard.png`, which supersede `r2-*`), attached to this spec's
pull request.
The pictures are HTML mock-ups with invented data; nothing of this design was seen in the installed
app, so criterion 1 captures it.

## Today

- The header turns load into words with no amount: "Memory is running low", "CPU is full", "GPU is
  full" (`messages/en/workStatus.json:219-221`).
- The load read samples every 5 s while visible (`src/views/work-status/model/use-worktree-load.ts:6`);
  Rust keeps only the previous sample (`src-tauri/src/work_status/load.rs:4`), and `MacLoad` carries
  memory, pressure, CPU, core count and GPU, no load average (`load.rs:46-56`).
- A state's age counts only while the screen stays open (`src/views/work-status/model/use-session-state-since.ts:9`), so a
  wait seen again after leaving Workshop starts at zero.
- Session state comes from Claude Code's session list, at most 10 s late (fifth exception).
  Subagents, the session's model, listening ports outside hosted sessions and tool-use records are
  read by no code (`src-tauri/src/work_status/` has no `subagents/`; record `67a26c36` allows a
  read no code does yet).
- The screen is a building of rooms with a By folder / By session switch kept in app storage
  (`src/views/work-status/ui/WorkStatusPage.tsx:80`, `:229`).
- Workshop writes nothing (`src-tauri/src/work_status/mod.rs:4`); a stale lock offers its Git
  command to copy (`src/widgets/work-tracks/ui/RoomPanel.tsx:180-183`). Nothing acts on load.
- Unknown: how the owner reads today's screen in the installed app beyond the three captures.

## Patterns that already worked

| Pattern | Mechanism, why it worked | How it fails | Atlas borrows | New in Atlas |
|---|---|---|---|---|
| Flight progress strips in a control room (assumption: from general knowledge of tower practice) | one strip per aircraft in a rack, ordered by what needs the controller next; fixed fields at fixed places | clutter past a rack's height | one row per agent, fixed columns, the waiting group first | the rack is time: every row runs to now |
| Sparklines (Tufte, *Beautiful Evidence*, 2006) | a word-sized trend beside the figure it explains | no scale, so height lies | an hour per row, now at the right edge | the capacity is drawn as a line; a gap is drawn as a gap |
| Activity Monitor's memory pressure graph (Apple, *Activity Monitor User Guide*, "View memory usage") | memory judged by pressure over time, not by bytes | bytes alone alarm on a healthy cache | pressure as the memory verdict and a state track | pressure tied to the agent holding the most |
| Alarm fatigue in clinical monitoring (The Joint Commission, *Sentinel Event Alert* 50, 2013) | too many alarms are tuned out; few, tiered alarms are acted on | every amber becomes wallpaper | two colours only, each with a word and a figure; a quiet agent never turns red | thresholds held 30 s before the verdict moves |

## Problem and alternatives

Workshop says words where a tower shows amounts: a count has no limit beside it, a level no
capacity, nothing has a past, nothing marks the line between fine, watch and act, and nothing on
screen returns memory. The cause is the screen's model (rooms per folder, a sentence per alarm),
not a missing figure: most figures are already read. Ranked by value to the owner against cost:

1. **Wait ages and the waiting path** (question 3): highest value, no new read. Round 1.
2. **The computer as amounts with an hour** (question 1): one more system call, no new process
   read. Round 1.
3. **Subagents, models and the activity of each agent** (question 2): the largest new reads.
   Round 1 reads subagents and models; Round 2 draws them with the tower.
4. **One press** (question 4): the only writes; needs the reads above to show what returns.
   Round 3.

| Option | Value | Usability | Feasibility | Local-first fit | Verdict |
|---|---|---|---|---|---|
| Status quo: the building, header sentences | none added | the owner leaves for Activity Monitor and `ps` | free | holds | lost: answers none of the four questions with a figure |
| The 2026-11-27 band over the rooms | question 1 only | a band bolted on; rooms still mostly empty | small | holds | lost: never built; questions 2 and 3 stay unanswered |
| A plane of time against memory | two measures | labels leave their points at 12 agents | medium | holds | lost |
| Four live terminals as the tower | shows text, measures nothing | hides agents 5 to 12 | the costliest to draw | holds | lost as the tower; Later as a split in the Agent space |
| **Chosen: one row per agent on one hour axis** | all four questions | 12 agents fit; it folds into the roster | three rounds | every read on this computer, shown only | chosen |

What breaks for someone who uses Workshop today: the By session view and the rooms go (TW-6,
TW-11); a room's facts move to the Agent space and the Worktrees space; the stored arrangement
choice is deleted. Every function the building had keeps a home (criterion 8).

## Flow

### Layout and spaces

- **Tower.** The title bar reads `folder / Workshop`, then the waiting count and its oldest age.
  Under it: an axis row (agents against the limit of 40; 60 min ago, 45, 30, 15, now; Cores, GB),
  the computer row, the offers (Round 3), the groups Waiting for you, Working and Resting, the
  start line, and a foot (read cadence, freshness, worktrees, merged, merged today). Each agent
  row: dot, name, branch; state word and age, model, commits, port; the activity lane from the
  session's start to now with the live line at its now end (the newest tool and one field from a
  closed list: a command, file, pattern, address or subagent type; any other tool, its name alone); cores and GB with their levels.
  Subagents branch from their agent's lane at their start (running first, latest on top).
- **Agent space.** The roster (the tower folded to 312 px) on the left; until Round 4 the centre
  is the agent's hour sheet: Work done (the lane at full width, tool runs, commits), Load (the
  hour of cores and GB), Running (programs per kind with count, GB, CPU, port), Subagents, and
  Open in Changes; one line says the agent runs in its own terminal or in Atlas's conversation.
- **This computer.** Processor (the hour, load average 1 and 5 min, idle cores), Memory (pressure
  over the hour, a stack per agent plus other programs), Who uses it (one row per agent and other
  programs, most memory first; columns programs, subagents, models, cores, GB), What you can do
  (offers, the fit), Models, and What this screen uses (the read's duration).
- **Worktrees.** Working, No agent and Merged, each with a count; untouched age; a stale lock's
  command to copy; Open agent on a working row.

| From | Gesture | Keyboard | Arrives |
|---|---|---|---|
| Tower, an agent row | press it | `↑` `↓`, `Enter` | Agent space |
| Anywhere in Workshop | press the waiting count | `⌘J` | Agent space of the longest wait; again, the next |
| Tower, the computer row | press it | `Enter` on row 0 | This computer |
| Tower, Show all or the foot's worktrees | press it | `Enter` | Worktrees |
| Any space | press Workshop in the path | `⌘Esc`; `Esc` while the roster has focus | Tower, same row focused, same scroll |
| This computer, a Who uses it row | press it | `Enter` | that Agent space |
| Worktrees, a working row | Open agent | `Enter` | that Agent space |

Workshop reopens on the last space used in this run. Ctrl+J is never taken. The entry from a row
to the Agent space takes 360 ms (`--motion-slow`): tower-only parts leave by 108 ms, shared parts
travel to their roster places from 36 to 216 ms, the lane ground widens from 90 to 288 ms, the
space's own parts arrive from 162 ms; the exit reverses in 240 ms. Reduced motion swaps the two.

### Measures and thresholds

Every threshold is decided; none waits on a guess.

| Measure (unit) | Form | Fine | Watch, amber | Act, red |
|---|---|---|---|---|
| 1-minute load ÷ cores (×) | trend + state | < 1.0 | ≥ 1.0 | ≥ 2.5 |
| Memory pressure (macOS level) | state + track | normal | warning | critical |
| GPU (%) | level | < 90 | ≥ 90 for six reads | none |
| Cores in use (of cores) | level, one cell per core | no threshold | none | none |
| Memory in use (GB of GB, per agent) | level, segmented | follows pressure | none | the heaviest agent while pressure is critical |
| Worktrees at work (of about N) | count | ≤ N | > N | none |
| Reading freshness (s) | age | ≤ 10 | > 15 | the read failed |
| A wait (min) | age + run on the lane | none | from the first second | ≥ 30 |
| Quiet subagent, quiet working agent (min) | age | < 10 | ≥ 10 | never |
| Failed session, not yet opened | state | none | none | ≥ 1 |
| Agents in one folder | count | 1 | 2 or more | none |
| Leftover processes (count, GB) | figure + offer | 0 | ≥ 1 | none |
| Untouched worktree (days) | age | < 7 | ≥ 7 | none |
| Agents against the limit | count, n / 40 | < 32 | ≥ 32 | 40 |
| One read (ms) | figure | no threshold | none | none |

The verdict: the first sample sets it at once, Overloaded from load ÷ cores ≥ 2.5 or pressure
critical, Busy from ≥ 1.0 or pressure warning or the GPU line, else Room to spare. After that a
change waits six samples (30 s): up at those lines, down only under 0.8 or 2.0, one level at a
time. The fit N = floor(A × 2.5 ÷ r5), at least 1, where r5 is the 5-minute load ÷ cores and A the
worktrees with 0.1 core or more under an agent, averaged over the last 5 minutes. A wait's age
counts from the first read that saw it; first seen already waiting, or with a hidden span inside,
it reads "about", and its colour follows the same figure. A row changes group only after its state
held 5 s, and never while the pointer or focus is in the list.

### Five forms

Each kind of measure has one form, so no legend is needed: **state**, a dot and a word; **level**,
a fill against its capacity (12 cells for 12 cores, "41 / 64"); **trend**, the last hour as a
stepped trace with now at the right, the capacity as a dashed line and a gap where Workshop was
hidden; **count**, pips against a limit with a divider; **age**, a duration in tabular figures. The
lane of an agent is its activity: tool-use records per 20 s for the hour, the newest two minutes
in the first ink. Fine is grey; three inks, amber and red, nothing else.

### Steps

1. When the owner opens Workshop, Atlas draws the tower from the reads it already holds and starts
   one load read every 5 s; the computer row says Reading until the first sample, then its verdict.
2. When an agent waits, Atlas moves its row to Waiting for you after 5 s, draws an amber run on its
   lane from the wait's start, shows the age amber, red from 30 minutes, and adds it to the title
   bar's count with the oldest age.
3. When the owner presses ⌘J, Atlas opens the Agent space of the failed-and-unopened agent, else of
   the longest wait; pressed again, the next; with none left it says `waits.none` and stays.
4. When the owner presses the computer row, Atlas opens This computer, with the same roster.
5. When leftover processes exist (Round 3), Atlas shows an offer under the computer row with the
   count, makeup and expected GB; a press puts a question in place of the button; Stop asks each
   to quit; the next read shows what came back, then the offer leaves.
6. When an agent's tree holds a dev server (Round 3: a Node.js, Python or Java process listening on a
   TCP port, not the agent program), its Agent space shows Stop beside the program
   with port, kind and expected GB, and the same question; while memory pressure is high or
   critical, the same offer also sits under the computer row.
7. **When the evidence is missing or wrong:** a failed load read shows `computer.verdict.unread`,
   draws no zero and leaves a gap; unreadable subagent files show `tower.subagents.unknown`, never
   an error; a session whose tool-use records are unreadable lights its lane from file changes; a
   process that changed between the offer and the press is not signalled and the list is redrawn
   (`act.changed`).
8. When the owner leaves Workshop, every read and timer stops; on return the hour shows a gap for
   the time away and every wait age it could not watch reads "about".

### Resource budget

| Resource | Budget |
|---|---|
| Reads | the existing 5 s load read and 10 s session-list read, only while Workshop is visible; one more system call a sample (load average); tool-use records ride the session-list read: the bytes appended since the last read, 256 KiB per file, about 1 MiB per session read (its own file first, then its subagents', the most recently active first); when more was appended, or on the first read, only the last 256 KiB |
| Sockets | one socket listing per process already under a listed agent's tree, per sample, counted; none for any other process |
| Timers | none new; the shared minute tick only; no `requestAnimationFrame` |
| Memory | the page's hour: 720 samples a series; 65 rows of a full hour under 600 KiB; lanes 180 counts per agent and subagent |
| Drawing | a trace is one stepped SVG path, at most one step per pixel, recomputed only when its sample arrives; 12 rows and row 0 in at most 400 DOM nodes |
| While hidden | no read, no timer, no listener |
| CPU | the load read stays under 1 % of one core with 40 worktrees and 64 sent pids (record `635500f0`) |

## States

| State | Web | macOS app |
|---|---|---|
| Normal (`r2-tower-normal-1512.png`) | Out of scope — Workshop is app-only; the website shows the app-only page (`appOnly.*`) | `computer.verdict.calm`; groups `group.*` with counts; lanes; press a row to open its space |
| Overloaded (`r2-tower-over-1512.png`) | Out of scope — same | `computer.verdict.over` red with `computer.cause.*`, `computer.queue`, `computer.pressure.critical`; offers (Round 3); waiting rows roomy, others dense; press an offer or a row |
| Empty, no agent (`r2-tower-empty-1512.png`) | Out of scope — same | `start.none.title`, `start.none.body`; up to eight worktrees that have not started, each with `panel.copyPath`; the computer row as normal |
| First sample | Out of scope — same | `computer.verdict.first`; levels empty; the rest drawn |
| Load read failed | Out of scope — same | `computer.verdict.unread`, `foot.failed`; the trace gaps; rows keep their lanes |
| Load switched off | Out of scope — same | no computer row, no load columns; `load.off` in What this screen reads; switch it on there |
| Session list off or unreadable | Out of scope — same | `sessions.chip.off` or `sessions.chip.unreadable`; agents rest under `row.stateUnknown`; no ⌘J target |
| Live line off | Out of scope — same | lanes without the live line; `reads.live.label` switch to turn it on |
| Subagents unknown | Out of scope — same | `tower.subagents.unknown` on the row, `tower.subagents.unknownWhy` on hover |
| 1040 px (`r3-tower-*-1040.png`) | Out of scope — same | name column 276, now column 166; model and port beside the name; the branch leaves the row (it stays in the Agent space head); live line at most 430 px (580 at 1512); dense rows show the age alone; nothing shrinks |
| Reduced motion | Out of scope — same | rows and spaces swap with no travel; traces still step per read |
| Workshop hidden | Out of scope — same | nothing runs; return shows `computer.gap` |
| An act in progress, done, refused (Round 3) | Out of scope — same | `act.stopping`; then `act.leftover.result` or `act.devServer.result` with `act.returned`; `act.devServer.stillRunning`; `act.changed` |
| Agent ended while its space is open | Out of scope — same | `agentSpace.ended`; ⌘Esc returns to the tower |
| Windows | Out of scope — same | `tower.windows`; worktrees and sessions still show |

## Readability floors

Owner, 2026-12-10: build it thinking about how the text reads. The design round measured every
string of ten pictures in Chromium (text, its ink composited with any opacity, and every painted
layer under its first pixel): round 2 had 187 strings under 7:1, 22 under 11.5 px and 14 with a bar
or line under them; the `r3-*` pictures on this pull request have none. The floors below are what
each slice that draws text must meet; "measured" is the r3 picture on the ground named.

| Role | Size / line, never smaller | Contrast floor | Ink | Measured |
|---|---|---|---|---|
| Agent name, computer name | `--text-body-lg` 14.5 / 22 | 12:1 | `--color-text-secondary`; the row waiting for the owner primary with `--font-weight-emphasis` | 12.1 on panel; waiting 16.7 |
| Verdict word | `--text-body-lg` 14.5 / 20 | 7:1 | primary; act `--workshop-act-text` | 16.7; 8.1 |
| State sentence | `--text-body` 13 / 20 | 7:1 | tertiary; a waiting row secondary | 7.3; 12.1 |
| Age | `--text-body` 13 / 20; dense row `--text-label` 11.5 / 20 | 7:1 | tertiary; a wait `--color-status-warning`; over 30 min `--workshop-act-text` | 7.3; 10.4; 8.1 |
| Meta: branch, model, commits, port | `--text-label` 11.5 / 20 | 7:1 | tertiary | 7.3 |
| Subagent type | `--text-body` 13 / 20 | 12:1 | secondary | 12.1 |
| Subagent model, ended age | `--text-label` 11.5 / 20 | 7:1 | tertiary | 7.3 |
| Subagent quiet age | `--text-label` 11.5 / 20 | 7:1 | `--color-status-warning` | 10.4 |
| Live line: command or path (mono) | `--text-body` 13 / 20 | 12:1 | secondary on `--workshop-scope-ground` | 12.8 |
| Live line: tool word | `--text-body` 13 / 20 | 7:1 | tertiary | 7.7 |
| Live line: the question to the owner | `--text-body` 13 / 20, emphasis | 12:1 | secondary | 12.8 |
| Figures in the now column | `--text-body` 13 / 16 (digits only: 15 in dense rows) | live 12:1, resting 7:1 | secondary; resting and the capacity tertiary | 12.1; 7.3 |
| Axis labels, column heads | `--text-label` 11.5 / 16 | 7:1 | tertiary; "now" secondary | 7.3 panel, 7.7 canvas |
| Chart labels (capacity, gap, pressure track) | `--text-label` 11.5 / 16 | 7:1 | tertiary on its own `--workshop-scope-ground` box | 7.7 |
| Group heads and counts | `--text-label` 11.5 / 20 | 7:1 | tertiary | 7.3 |
| Foot | `--text-label` 11.5 / 20 | 7:1 | tertiary; the live value secondary | 7.3; 12.1 |
| Key hints (⌘J, ⌘Esc, Enter) | `--text-label` 11.5 / 16 | 7:1 | secondary on the overlay chip | 10.5 |
| Start lanes: branch | `--text-body` 13 / 20, mono | 12:1 | secondary | 12.1 |
| Section sentences in the spaces | `--text-body` 13 / 20 | 7:1 | tertiary on panel | 7.3 |

Rules that go with the table:

1. **No caption step.** Nothing in Workshop uses `--text-caption` (10.5 px); no text is under 11.5 px.
2. **Quaternary is a mark ink only:** tape bars, branch lines, hollow dots, pips; never text.
3. **Eye-comfort ceiling.** Primary (16.7:1) is for one short string each: a title, the verdict
   word, the waiting row's name. Sentences, command text and the terminal stay at or under 13:1.
4. **On a pressed or selected ground every ink steps up one** (tertiary on panel plus
   `--color-overlay-2` measures 6.4:1, so a selected row's tertiary becomes secondary).
5. **Nothing on `--color-elevated` uses tertiary** (6.8:1 there): lists, columns, heads and feet sit
   on panel; only the terminal block is elevated.
6. **Text has a ground of its own.** The live line and the chart labels are boxes filled with
   `--workshop-scope-ground`, and grid lines, bars and branch lines stop at the box; rows of words
   (offers, the empty-state sentence) are filled with panel. No bar or line comes within 2 px of a
   glyph box. Each such box carries `data-text-ground`.
7. **At 1040 nothing shrinks; things move or leave.** The model and port move beside the name, so
   the second line keeps the commit count with its word; the branch name leaves the row and stays in
   the Agent space head; the name column is 276 px.
8. **A phrase shows whole or not at all.** No label ends in an ellipsis inside a phrase.
9. **Korean line height** is at least 1.39 times the size; only digit-only figures run tighter.

**Danger text.** Words and figures in the act colour use a new Workshop token,
`--workshop-act-text` (`#f09090` in the pictures, 8.1:1 on panel): `--color-danger-text` measures
5.7:1 on panel. Fills and dots keep `--color-status-danger`, and the global danger text token does
not change in this work. TW-1 adds the token.

**Cutting text in the middle**, measured after layout against the room the text has:

- `midPath(text, max)`, a command or path, loses in this order: (1) the middle folders, (2) the
  first folder, (3) the command's words, (4) last, the middle of the file name, keeping its start
  and extension. It never cuts from the end. In a list of changed files, a row that would reach
  step 4 takes a second line instead.
- `midBranch(text, max)`, a branch name: the kind goes first (`…/release-2-10-8`), then words from
  the middle (`…/settings-…-rereview`); the last words stay whole.

**Proofs** (rows TW-1 and TW-6 below; each later slice that draws text extends them):

- unit tests for `midPath` and `midBranch` with the cases above;
- a style contract over `src/views/work-status/**`, `src/widgets/workshop-*/**`,
  `src/shared/ui/measure/**` and `src/features/workshop-*/**`: no `--color-text-quaternary` and no
  `--text-caption` on text;
- a rendered check at 1512 × 900 and 1040 × 800 asserting for every text node at least 11.5 px, at
  least 7:1 on its own ground (the composited layers under its first pixel, or its
  `data-text-ground` box), and no bar or line under it or within 2 px of it.

## Copy

English below; Korean, Japanese and Chinese in `messages/{ko,ja,zh}/workStatus.json` under the
same keys (namespace `workStatus`). A slice that changes a string changes all four.
Kept keys: `title`, `header.waiting`, `header.mergedToday`, `room.waitingApproval`,
`room.waitingAnswer`, `room.working`, `room.replied`, `room.sessionFailed`, `room.untouched`,
`room.lockLeft`, `room.lastCommit`, `git.uncommitted`, `panel.copyPath`, `panel.copyCommand`,
`panel.loadTitle`, `monitor.lastHour`, `monitor.justNow`, `tower.failed`, `tower.windows`,
`tower.other`, `tower.pressure.*`, `tower.subagents.*`, `tower.leftover.someLeft`, `tool.*`,
`sessions.*`, `reads.*`, `load.off`, `load.status`, `load.tool.*`, `pulse.*`.

| Key | Where it appears | English |
|---|---|---|
| `waits.oldest` | title bar, after the count | longest {age} |
| `waits.none` | announced on ⌘J with no wait | No agent is waiting for you. |
| `age.minutes`, `.hours`, `.about`, `.ago` | every age | {minutes} min · {hours} h {minutes} min · about {age} · {age} ago |
| `path.computer`, `.worktrees`, `.back` | title bar path; the back link | This computer · Worktrees · Tower |
| `keys.nextWait`, `keys.back` | shortcut sheet, Workshop section | Next agent waiting for you · Back to the tower |
| `axis.agents` | axis row, left | Agents {running} / {limit} |
| `axis.hourAgo`, `.now`, `.cores`, `.memory` | axis row | 60 min ago · now · Cores · GB |
| `computer.name` | computer row | This computer |
| `computer.verdict.first`, `.calm`, `.busy`, `.over`, `.unread` | beside the name | Reading · Room to spare · Busy · Overloaded · Not read |
| `computer.cause.queue` | cause line | {times} times more work than cores |
| `computer.cause.pressureHigh`, `.pressureCritical`, `.gpu` | cause line | Memory pressure is high · Memory pressure is critical · GPU above 90% for 30 seconds |
| `computer.fit.label`, `computer.fit.count` | under the verdict | Worktrees at work · {running} / about {fits} |
| `computer.queue` | under the cores level | Queue ×{times} |
| `computer.pressure.high`, `.critical` | under the GB level | Pressure high · Pressure critical |
| `computer.capacity` | the trace's dashed line | {cores} cores |
| `computer.gap`, `computer.gapShort` | inside a gap, 110 px or more; 50 px or more | While Workshop was closed · Closed |
| `computer.pressureTrack` | the pressure track's label | Memory pressure |
| `group.needsYou`, `.working`, `.resting` | group rows | Waiting for you · Working · Resting |
| `row.stateUnknown` | state word when unread | Unknown |
| `row.commits` | row, second line | {count, plural, one {# commit} other {# commits}} |
| `row.noNews` | a row with no event yet | Nothing yet |
| `row.live.ask` | live line of an agent waiting for approval | Run it? {command} |
| `row.subagent.quiet`, `.ended` | subagent label | quiet for {age} · ended {age} ago |
| `start.line`, `start.all` | start line | {count, plural, one {# place to start} other {# places to start}} · Show all |
| `start.ahead` | a start lane | {count, plural, one {# commit ahead} other {# commits ahead}} |
| `start.none.title`, `.body` | empty tower | No agent is running · Start an agent in one of these worktrees from your terminal, and its work runs along that line. |
| `foot.cadence`, `.ago`, `.failed` | foot, left | Read every 5 seconds · {seconds} s ago · Read failed |
| `foot.worktrees`, `foot.merged` | foot, right | {count, plural, one {# worktree} other {# worktrees}} · {count} merged |
| `roster.title` | roster head | Agents |
| `agentSpace.did`, `.toolRuns` | Work done section | Work done · {count, plural, one {# tool run} other {# tool runs}} |
| `agentSpace.running`, `.memory`, `.cpu` | Running section | Running · Memory · CPU |
| `agentSpace.subagents`, `.noSubagents` | Subagents section | Subagents · No subagent ran in the last hour. |
| `agentSpace.noPrograms` | Running, empty | No program is running under this agent. |
| `agentSpace.ownTerminal`, `.inAtlas` | the centre's line | This agent runs in its own terminal. Answer it there. · This agent runs in Atlas's agent conversation. Answer it there. |
| `agentSpace.openChanges` | space head | Open in Changes |
| `agentSpace.ended` | the centre, after the agent ended | This agent has ended. Its last hour stays here until you go back to the tower. |
| `computerSpace.processor`, `.loadAverage` | Processor head | Processor · Load average 1 min {one} · 5 min {five} |
| `computerSpace.noQueue`, `.idleCores` | beside the processor figure | Nothing queued · {cores} cores idle |
| `computerSpace.memory`, `.memoryRule`, `.pressureFor` | Memory head | Memory · judged by macOS's pressure · Pressure {level} for {age} |
| `computerSpace.who`, `.byMemory` | Who uses it head | Who uses it · most memory first |
| `computerSpace.column.programs`, `.subagents`, `.models` | Who uses it columns | Programs · Subagents · Models |
| `computerSpace.acts`, `.nothingToReturn` | What you can do | What you can do · Nothing to return now: no leftover process. |
| `computerSpace.fitMore` | What you can do, under the pips | {count, plural, one {At this load, about # more worktree can start work.} other {At this load, about # more worktrees can start work.}} |
| `computerSpace.models`, `.modelsOf` | Models head | Models · sessions and subagents |
| `computerSpace.ownCost`, `.readTime` | What this screen uses | What this screen uses · One read |
| `worktreesSpace.noAgent`, `.merged`, `.openAgent` | Worktrees groups and act | No agent · Merged · Open agent |
| `act.leftover.button`, `.what` | offer row | Clean up · {count, plural, one {# leftover process} other {# leftover processes}} |
| `act.leftover.ask` | the question in place | {count, plural, one {Ask # leftover process to quit?} other {Ask # leftover processes to quit?}} About {memory} comes back. Nothing else is touched. |
| `act.leftover.result` | offer row, the next read | {gone} quit · {memory} came back |
| `act.devServer.button`, `.what` | Running row; tower offer | Stop · {agent}'s dev server |
| `act.devServer.ask` | the question in place | Stop {kind} on port {port}? The {agent} session keeps running. About {memory} comes back. |
| `act.devServer.result`, `.stillRunning` | the next read | {kind} on port {port} stopped · {memory} came back · {kind} on port {port} did not quit and is still running. Stop it in {agent}'s terminal. |
| `act.expected`, `act.returned` | GB column of an offer | −{memory} expected · −{memory} returned |
| `act.confirm`, `.cancel`, `.stopping` | question buttons; while acting | Stop · Cancel · Stopping… |
| `act.changed` | a refused act | Nothing was stopped: it changed after Atlas listed it. The list is updated. |
| `reads.live.label`, `.caption` | What this screen reads | What each agent is doing · Shows on each row the newest tool its agent ran and what it works on, such as a command or a file. |
| `live.status` | the switch's detail | A row shows the newest tool its agent ran and one thing it works on: the command, the file, the search pattern, the address or the subagent type; for any other tool, its name alone. Atlas reads it from {tool}'s own session file on this computer, keeps only that one line in memory, never writes it down or sends it, and drops it when you switch this off. |

## Edge cases

- **Zero agents:** the empty state; ⌘J announces `waits.none`. **One:** one row, roomy.
  **Largest measured:** load 34.3 on 12 cores with 62 leftover processes (record `ed30a160`);
  designed for 12 agents (`r2-tower-over-1512.png`): waiting rows roomy, the rest dense (34 down to 28 px), then the list scrolls with the computer
  row pinned; subagents past 12 show `+n`; 40 agents is the limit the axis shows.
- **First run:** no hour yet: the trace starts at the first sample; ages read "about".
- **Hangul:** names and branches never cut inside a syllable; the live line likewise.
- **Moved, renamed or unreadable repository folder:** `unreadable` as today; the hour is dropped
  with a repository change.
- **A worktree removed while its agent runs:** the row stays under its session until the session
  leaves the list; Worktrees drops it on the next Git read.
- **Two edits at once:** two agents in one folder are two rows; Worktrees counts the folder once
  and marks `2` amber.
- **pid reuse:** a row key is pid plus start second; a reused pid is a new row.
- **Offline:** nothing here uses the network; the session list runs with every network operation
  denied (fifth exception).
- **A wait during a hidden span:** the age reads "about" and turns red on the same figure.

## Out of scope

- Ending, pausing or reprioritising a session or a build: refused (record `ed30a160`); a priority
  change is not built.
- Removing merged worktrees, and their build-folder sizes: no slice (controls spec slices 3, 4).
- Commit marks on the lane: they need each commit's time from Git; Later 2.
- A subagent's task words: `description` stays unread (record `67a26c36`).
- Lines changed per file and overlapping files: the fourteenth exception, hosted sessions only.
- Atlas's own CPU and memory: no read exists; the screen shows the read's duration only.
- Notifications, sounds, rail badges, money or tokens.
- Marking a model unwanted: not asked for.
- Windows: one line, as today.

## Acceptance criteria

Each slice also runs `pnpm checks:changed -- --run --slice`, and every slice that draws text attaches a
1040 capture measuring each of its text roles against the readability floors. `cargo… <filter>` is
`cargo test --manifest-path src-tauri/Cargo.toml --lib <filter>`; `e2e <spec>` is
`pnpm build:unless-built && PLAYWRIGHT_STATIC=1 pnpm exec playwright test <spec>`.

| Slice | Round | Gives | Fails when | Checked by |
|---|---|---|---|---|
| TW-P | 0 | this spec, the record, the rule split, the exception rows | a check is red; a line commit 1 removed from `surface-exceptions.md` is missing, character for character, from `surface-exceptions-workshop.md`; a threshold is marked guess | `pnpm decisions:check && pnpm docs:links && pnpm docs:language && pnpm agents:check && pnpm test:contracts` |
| TW-1 | 1 | the computer row, the five forms (no trace), the wait line | the header still says `header.memory`, `.cpu` or `.gpu`; a figure lacks its capacity; a text node in Workshop's paths uses `--color-text-quaternary` or `--text-caption`; `--workshop-act-text` is missing or `--color-danger-text` changed; text leaves the row at 1512 or 1040, ko or en; a colour is not a token; the row renders more often than samples arrive; load off leaves the row or sends an ask, and on again it does not return with the next sample | `pnpm test:run src/shared/ui/measure`, `tests/contract/design/workshop-text-ink.contract.test.ts` (new), `e2e tests/e2e/work-status-load.spec.ts`, `pnpm ui:look` |
| TW-2 | 1 | load average, the verdict, the fit | fixtures 0.9, 1.1, 2.4, 2.6, 2.2, 1.9 do not follow the verdict rule; a value swinging over 2.5 for 10 minutes rises more than once; 8 worktrees at 34.3 on 12 cores is not "fits 6"; the count of process reads changed; a planted argument appears; fewer than 12 measured pairs (three over 2.5, three under 2.0) are printed on the pull request | `cargo… work_status::load`, `signals/computer-verdict.test.ts` |
| TW-3 | 1 | the hour | a sample 721 keeps the first; samples 20 s apart join; a failed sample draws zero; 65 full rows exceed 600 KiB; one sample recomputes more than one path, or a path has more steps than pixels; the store owns a timer; leaving and returning loses the hour | `signals/load-history.test.ts`, `hour-trace.test.tsx` |
| TW-4 | 1 | subagents, models, branch data | the 2026-11-27 plants A to G read otherwise (A, C, D, E running; C quiet 40 min; B absent; F unknown; G nowhere); with a transcript over 256 KiB whose first-read tail begins after C's last record, C is absent instead of unknown; a planted string, session id or path reaches a payload or log; a second read rereads bytes; one session read takes more than 1 MiB; a session or subagent back within the hour rereads bytes; a 41-character or control-character model is returned; missing files raise an error; an unchanged answer carries rows | `cargo… work_status::agent_sessions` |
| TW-5 | 1 | wait ages | a wait is not amber at first sight or not red at 30 min; a hidden span resets the age or leaves it without "about"; a state under 5 s reorders; ⌘J's order is not failed-unopened then longest; a quiet subagent turns red; a timer beyond the minute tick | `signals/wait-ages.test.ts`, `use-session-state-since.test.ts` |
| TW-6 | 2 | tower rows, lanes, branches or pips | one agent appears twice; two rows' now edges differ by more than 0.5 px; a group is out of order or moves under the pointer; among 40 rows one change re-renders more than one row; an off-screen row computes a path; a text colour is outside three inks, amber and red; anything moves without a new read; `↑` `↓` skip row 0; a row without TW-4's data draws branches instead of the count; `midPath` or `midBranch` breaks a case of Readability floors; at 1512 × 900 or 1040 × 800 a text node is under 11.5 px, under 7:1 on its ground, or has a bar or line under it or within 2 px; the branch shows in a row at 1040 | `signals/tower-rows.test.ts`, `src/shared/lib/work-status/text-fit.test.ts` (new), `e2e tests/e2e/workshop-tower.spec.ts`, `workshop-tower-geometry.spec.ts`, `workshop-readability.spec.ts` (new), `pnpm ui:audit` |
| TW-7 | 2 | frame, roster, navigation, ⌘J, ⌘Esc | `↓ ↓ Enter` then `⌘Esc` loses the focused row or `scrollTop`; ⌘J from the tower, an input and a space does not open the longest wait, then the next, then announce none; Ctrl+J does anything; the roster differs from the tower in rows, order or figures; `Enter` then `⌘Esc` pressed at once loses focus | `e2e tests/e2e/workshop-navigation.spec.ts`, a frame-by-frame recording |
| TW-18 | 2 | tool-use activity and the live line | markers planted in a tool result, message text, Write `content`, Task `description` and `prompt`, and Bash `description` appear in a payload or on screen; a tool outside the closed list shows more than its name; the live line is in a log or error; a returned line is over 160 characters, holds a control or direction character, or is cut inside a syllable; one read takes more than 256 KiB of a file, or a second read rereads bytes; with the switch off the line is in a payload or Rust answers an ask; a hosted session's file is opened | `cargo… work_status::agent_sessions` |
| TW-8 | 2 | Agent space | an outside session lacks the hour sheet or `agentSpace.ownTerminal`; a subagent lacks type, model, worktree or "no worktree" and its age; unknown subagents show an error; programs lack count, GB or CPU; Open in Changes does not open Changes; the activity read runs while the tower shows | `e2e tests/e2e/workshop-agent-space.spec.ts` |
| TW-9 | 2 | This computer | agents plus other programs do not sum to memory in use within rounding; a Who uses it row does not open its agent on `Enter`; the calm state shows an offer or amber; the read's duration is missing | `e2e tests/e2e/workshop-computer-space.spec.ts` |
| TW-10 | 2 | Worktrees | the three groups lack counts; a 7-day worktree is not amber with its age; a stale lock lacks its command to copy; the bridge gained a writing command | `e2e tests/e2e/workshop-worktrees-space.spec.ts` |
| TW-11 | 2 | the building leaves | a function of the building has no new home: the repository chooser, the reads switches, merged today's link to Changes, the cleanup command | `pnpm typecheck && pnpm lint && pnpm knip && pnpm messages:check && pnpm test:run` |
| TW-12 | 3 | the signal gate | a changed start, uid, parent, name or folder still gets a signal; pid 1, Atlas, an ancestor, an agent program, an unlisted pid or a stale generation gets one; any `SIGKILL`, `SIGSTOP` or group signal; a log line holds a path or follows its signal | `cargo… work_status::process_signal` |
| TW-13 | 3 | stop leftover processes | of six planted sleepers anything but the removed-folder `node` orphan is offered; the expected GB is not the offered sum; the next read does not state what quit and came back; a modal opens | `cargo… work_status::leftovers`, `e2e tests/e2e/workshop-stop-leftovers.spec.ts` |
| TW-14 | 3 | ports and the dev-server stop | a stand-in on two TCP ports returns other than those two; a UDP, Unix or connected socket returns anything; the agent program, a process outside every listed agent's tree, a listener under a page-sent pid that is not Claude Code or Codex, or an Other-kind listener is offered; more socket listings in a sample than processes under listed agents (a counted fake source); a second process is signalled; no question precedes the signal | `cargo… work_status::load`, `cargo… work_status::dev_server_stop`, `e2e tests/e2e/workshop-stop-dev-server.spec.ts` |

1. **Pictures before rows.** Given the r3 set, when TW-6 starts, then r3 pictures exist of the
   Agent space without a terminal (decision: the hour sheet), This computer overloaded, and
   Worktrees at 1512 and 1040, each meeting Readability floors, attached to TW-6's pull request.
   Checked: the pull request.
2. **The computer answers in figures.** Given the fake bridge at load 34.3 on 12 cores and pressure
   critical, then the row says Overloaded with `computer.cause.pressureCritical`, `11.6 / 12` over
   12 cells, `62.1 / 64` with the heaviest agent's segment red, and the header has no
   `header.memory`. Checked: TW-1, TW-2.
3. **A wait is never lost.** Given an agent waiting since before Workshop opened, when the owner
   leaves Workshop for 31 minutes and returns, then its age reads "about" and is red. Checked: TW-5.
4. **The hour is honest.** Given Workshop hidden for 8 minutes, then the trace shows a gap with
   `computer.gap` and no interpolated step, and a failed sample draws no zero. Checked: TW-3.
5. **Keyboard only.** Given 12 agents, `⌘J`, `⌘J`, `⌘Esc` lands on the tower with the second wait's
   row focused and the scroll unchanged. Checked: TW-7.
6. **Nothing leaks.** Given `ATLAS_PLANTED_7f3c` in a tool result, a second argument, a
   `description` and a session id, then it appears in no payload, log or error, and the live line,
   when shown, appears in no log line. Checked: TW-4, TW-18.
7. **One press returns memory, never a session.** Given six planted sleepers and a stand-in dev
   server under a listed session, when the owner presses Clean up and Stop, answers each question,
   then only the qualifying processes get `SIGTERM`, the agent program is untouched, and the next
   read shows `act.returned` with the measured GB. Checked: TW-12 to TW-14.
8. **Recovery and the owner's moment.** Given the installed app after Round 2, when load is switched
   off, then the computer row leaves and no ask is sent; on again it returns with the next sample;
   and in a walk the owner names the verdict and the agent waiting longest within 5 seconds. After
   Round 3 the walk records whether he still opened Activity Monitor or `ps`. Checked: an
   installed-app walk with captures, per round.

## Risks

1. **The lane reads as noise.** 180 bars a row at 12 rows may look like static and hide the wait.
   Answer: the wait run sits on the baseline in amber, the newest two minutes alone use the first
   ink, and criterion 8's walk asks for the longest wait within 5 seconds.
2. **Claude Code changes its files.** Tool-use records and subagent files are undocumented; a
   release can silence lanes and subagents. Answer: an unknown form reads unknown, lanes fall back
   to file changes, and TW-4 and TW-18 plant every known form.
3. **Cost while hidden or at 40 agents.** Module stores (hour, wait ages) can keep timers or grow
   keys as pids churn. Answer: the stores own no timer (`vi.getTimerCount()`), rows expire an hour
   after they leave, and TW-6 counts renders and path computations at 40 rows.

## Later

1. Terminals in the Agent space (Round 4): TW-15 amends the terminals spec, including the sixteen
   ANSI colours re-derived so each normal colour is at least 7:1 on `--color-elevated` and the bright
   ones stay distinct; next once Round 3 ships.
2. Commit marks on the lane: next when the owner asks when a commit landed.
3. A subagent's task words: needs a record reversing part of `67a26c36`; next if type and model do
   not tell subagents apart.
4. Remove merged worktrees, with build-folder sizes (controls spec slice 3): next if the owner
   still removes them by hand after Round 3.
5. Atlas's own CPU and memory on This computer: next if the screen's cost is questioned.
6. A per-model warning: next if the owner marks a model unwanted.

## Owner question

None. The plan required the owner to see every state's picture before rows are built; the lead
decides it under the owner's delegation of 2026-12-09, with the r2 pictures on this pull request and
criterion 1's missing pictures before TW-6. Reverse it by an owner objection on the pull request:
TW-6 then waits.

## Revisions

- 2026-12-09: first draft.
- 2026-12-10: after the independent review: the live line shows one field from a closed list per
  tool; the dev-server stop admits only Node.js, Python and Java under a page-sent pid Rust's own
  listing names as Claude Code or Codex; appended bytes are read up to 256 KiB, else the last
  256 KiB; socket listings are counted; TW-14 and TW-18 plant the new cases; Korean copy drops the
  particle after `{kind}` and uses the catalogue's pressure terms in all locales. The owner's
  readability requirement of 2026-12-10 adds Readability floors.
- 2026-12-10: Readability floors take the design round's measured table, rules and middle-cut
  order (`r3-readability.md`, with the `r3-*` pictures on the pull request). Lead decisions on its
  questions: the terminal palette is re-derived in TW-15 as a terminals-spec amendment; danger
  words and figures use a new `--workshop-act-text` (about 8:1 on panel) while fills keep
  `--color-status-danger` and `--color-danger-text` is unchanged; at 1040 the branch leaves the row
  and stays in the Agent space head; the Agent space has no End act, since Atlas does not end a
  session here, and `workStatus` holds no key for one. TW-1 and TW-6 gain the readability proofs.
- 2026-12-10: after the review of Round 1's build: one session read takes at most about 1 MiB of
  transcripts; a cursor outlives its session or subagent leaving the targets by an hour, and a line
  still being written is read whole the next time; a running subagent quiet since before a first
  read's tail is unknown; the page sends back the read serial it holds, and an unchanged answer
  carries no rows. The live line leaves Round 1 and returns with its switch in TW-18.
