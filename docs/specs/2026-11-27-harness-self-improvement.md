---
title: Self-improvement in Harness — a quiet background check, ranked proposals, and growth the person can see
doc_type: spec
status: draft
area: harness
date: 2026-11-27
decisions: [d73dd377, 4919ff56, aa764ca0, d55c209e, a5248290, 4090ce40]
---

# Self-improvement in Harness — a quiet background check, ranked proposals, and visible growth

**In one minute.**

- *Self-improvement* means the files around the agent get better; the model does not change. A
  change counts only when something outside the model judges it: Git, or the person's later
  session numbers.
- **Nothing to set up or run.** Once a repository is connected, the app checks Claude Code's
  sessions for it every 6 hours or the interval they pick, after a session ends, while the Mac is
  not busy, and keeps
  numbers and names only. A one-line notice says so before the first check.
- **Quiet until worth acting on.** One count on the Harness rail item, which opens Improve. At most
  three proposals, the costliest first; findings with one cause are one proposal.
- **One proposal, one decision.** The problem, the evidence (numbers and where), the exact change,
  what it costs at every session start, **Keep** or **Dismiss**. Undo is one press.
- **Growth the person can see.** "Since you started" leads with their own figures week by week,
  from a starting point measured at the first check, and gives each kept change Helped, No change
  or Worse once enough sessions follow, or says plainly that there is not enough history. There
  are no points, scores or streaks.

**Words.** A *check* is one background or Check now pass. A *finding* is one measured pattern; a
*proposal* is findings with one cause and one write; a *notice* has nothing to write. A *habit note*
is a memory note `atlas-<kind>.md` whose text is Atlas's own. A *session* below means a main
session, or a subagent run for subagent briefs; each kind has one figure per session. The *trigger
window* is the 7 days that first raised a kind. A kept change's *starting point* is the sessions
before its Keep and outside that window. *Weekly cost* is a share of the last 7 days' context
tokens or turn minutes. The
*ledger* is the numbers Atlas keeps per session file, per check and per Keep. *Note*, *index*
(`MEMORY.md`), *citation*, *move* and *typed message* keep their meanings from this spec's
2026-11-27 text (commit `d55ec2e7bd`); *turn* and *context* those of
`docs/specs/2026-11-28-harness-token-inspector.md`.

## What self-improvement means here

Atlas builds only forms where an outside signal judges each change and a person keeps it. Not
built: unreviewed writes to notes or rules (planted memory text attacks later sessions,
[Gadgil et al. 2026](https://arxiv.org/abs/2607.14611)); a model grading itself
([Huang et al., ICLR 2024](https://arxiv.org/abs/2310.01798)); an agent rewriting its program;
prompt tuning; a generated `AGENTS.md` overview. Every rule costs something: context files raised
cost without raising success ([Gloaguen et al. 2026](https://arxiv.org/abs/2602.11988)), and models
follow fewer instructions as their number grows
([IFScale, 2025](https://arxiv.org/abs/2507.11538)). So a removal weighs like an addition, and a
rule that must never be broken belongs in a hook, not a note.

## Person and moment

1. **The owner, who runs Claude Code and Codex on several worktrees.** 2026-11-27: "one click in
   Harness makes self-improvement possible." 2026-12-11, relayed by the lead: it should run on its
   own like Claude Code's reported auto-dream, they want to run nothing by hand, writes still wait
   for Keep, it must be quiet and never a wall of findings, and growth must be felt, visibly: today
   nothing shows them that they and their harness are improving. No capture exists of them using
   Improve; criterion 1 takes one.
2. **Someone learning coding agents (not observed)** does not know every answer re-reads the whole
   context; a proposal says it with their own numbers.
3. **Someone who wants an ontology without agents** has no sessions or memory: Improve says so
   (`empty.*`), the rail shows no count, nothing else changes.

## Today

Read at `f35dc4eb46`; no running screen was looked at.

- **Not built.** Harness has two views (`src/shared/lib/navigation/screen-searches.ts:101`);
  `harnessImprove.json` and `harnessTokens.json` are used by no source; `pnpm harness:tokens` is a
  contributor script.
- **Reusable parts.** The rail draws a count per destination, `9+` past nine
  (`src/widgets/app-nav-rail/ui/AppNavRail.tsx:72`, `:286-294`); Harness is its `architecture`
  item (`:139`). Work status reads load averages and memory pressure on macOS only
  (`src-tauri/src/work_status/load.rs:7`, `:56-61`; `load/source.rs:23-27`). Harness Setup counts
  what Claude Code loads at session start and Codex's 32 KiB cap
  (`src/widgets/harness-setup/model/harness-setup.ts:105-121`, `ui/HarnessSessionLoad.tsx:10`).
  `create_entry_atomically` creates a name and refuses one that exists
  (`src-tauri/src/confined_files.rs:178-180`); the atomic replace publishes with `renameat`
  (`:337`), which does not compare what it replaces. `StateDot` and `CountPips` exist
  (`src/shared/ui/measure/state-dot.tsx`, `count-pips.tsx`). Settings › Privacy · data › Stored on
  this computer lists the search index with size, Delete and a switch
  (`messages/en/settingsPrivacy.json:71`).
- **No hook writer.** `src-tauri/src/harness_scopes/` reads hooks and writes none, so `3b55c4d4`'s
  hook changes are not built.
- **Standing reads needed a press.** Tokens read session files "after Inspect token use" and stored
  only the mark (`d55c209e`); the Workshop's run reads "no schedule, idle, power or priority"
  (`.claude/rules/surface-exceptions.md:113`); the trust guide said Atlas reads only the folders
  you choose (`docs/guide/trust.md:43` before this change, now `:49-53`).
- **Measured on the owner's Mac, 2026-12-11.** The memory folder holds 2 notes and a 328-byte
  index (167 notes on 2026-11-27). `~/.claude/settings.json` sets `cleanupPeriodDays` 7; 11 session
  files of this repository changed in 7 days. Load averages at 17:46: 4.93, 27.00, 23.36 on 18
  logical cores.
- **The owner's script** (`~/.claude/tools/session-report.py`, not in the repository), 7 days, 3
  sessions and 6 subagent runs, as relayed: sessions at 315K and 334K tokens with 27 and 34
  prompts; 22 tool results over 15,000 characters, the largest 47K; one subagent of 115 calls at
  188K; `SessionStart:resume` hooks averaging 1.8 s; of 79 turn-minutes, model 38, tools 36,
  waiting on the person 3, hooks 1.6.

**Unknown:** whether Claude Code marks a session ended (Atlas uses 30 minutes without a write);
whether a permission wait can be told apart from a tool's run time (no field found); whether a
habit note changes what the agent does; how often the load gate opens on this Mac (Risk 3).

## Patterns that already worked

| Pattern | Mechanism, and why it worked | How it fails | What Atlas borrows (mechanism only) |
|---|---|---|---|
| Claude Code auto-dream ([finisky](https://finisky.github.io/en/claude-code-auto-dream), [Tessl](https://tessl.io/blog/anthropic-tests-auto-dream-to-clean-up-claudes-memory/); unofficial) | Between sessions, after time and sessions accumulate, a background pass consolidates memory. | It writes unreviewed and grades its own work. | A trigger of elapsed time plus new sessions; never its writing. |
| Renovate ([noise reduction](https://docs.renovatebot.com/noise-reduction)) and Tricorder ([Sadowski et al., CACM 2018](https://doi.org/10.1145/3188720)) | Proposals a person merges, grouped and capped; analyses whose results people mark not useful get suppressed. | Ungrouped, people stop reading. | Grouping by cause, a cap, and dismissals per kind that raise that kind's bar. |
| GitHub Copilot memory ([GitHub blog, 2026](https://github.blog/ai-and-ml/github-copilot/building-an-agentic-memory-system-for-github-copilot/)) | Each memory cites code and is checked before use; one that no longer holds is dropped. | A citation can resolve while its meaning moved. | A proposal that expires when its evidence no longer reproduces. |
| Factorio's production graphs, Hades' upgrades; GitHub's streak removal ([Moldon et al., ICSE 2021](https://arxiv.org/abs/2006.02371)); rewards and motivation ([Deci, Koestner and Ryan 1999](https://doi.org/10.1037/0033-2909.125.6.627)) | Progress shown as the player's own measured flows and choices, including a choice tried and dropped. Removing streaks changed how people worked, so counters drive behaviour for their own sake; rewards can undermine interest. | Points, streaks and scores become the goal. | The person's own figures over time and a tick per Keep; "tried, removed" counts as progress; no points, levels, streaks or scores. |

## Problem and alternatives

**Ranked by value against cost.** (1) One session carrying many tasks: 2 of 3 sessions, the
largest cost, but a human habit; a note can only make the agent suggest, so the live hook is
Later 1. (2) Whole outputs read into context: 22 results. (3) A subagent with too wide a brief.
(4) Long calls and repeated commands: minutes. (5) Visible growth: without it the person cannot
tell anything improved (owner, 2026-12-11). (6) Memory paths, index and stale notes: this Mac has 2
notes, so slice 1 would build Git move chains and link surgery for nothing it can show; slice 2.
(7) Tokens' other findings: advice with no writer. (8) Repeated corrections with the agent: sends
text.

| Option | Gives back | Costs | Verdict |
|---|---|---|---|
| Status quo: the owner's weekly script | a report | no Keep, no judgment, no growth | loses |
| A one-press live run (this spec before 2026-12-11) | the same findings | a press nobody makes | loses |
| Auto-dream style: the pass also writes | zero presses | unreviewed writes into files every session loads | loses |
| A health score or points for progress | a feeling of growth | rewards the counter; sums guesses | loses |
| **Background check, three ranked proposals, Keep, week by week figures and verdicts** | improvement with no run, each change seen and judged | a read with no press and a ledger, under `a5248290` | **chosen** |

## Slice 1 — the check, proposals, Keep, verdicts, and Since you started

### The background check

**Notice.** From connecting a repository until its first check ends, Harness shows
`notice.firstCheck` at the top of each Harness tab (Improve's not-checked block holds it,
`docs/specs/2026-12-11-harness-four-tabs.md`); Improve keeps it in What this read. It is shown, not asked.
No check of a repository starts until its notice has rendered once (a flag per repository),
however it was connected: in Harness, from the agent panel's `connectSource`, or before this
update.

**When.** In the app, unless switched off (`read.switch`, or `harnessSwitch` in Settings). Rust looks
every 60 s and starts a check when all hold:

| Condition | Value | Why |
|---|---|---|
| Notice | rendered once for this repository | nothing is read before the person could see why |
| App open | 2 minutes | start-up stays fast |
| Since the last check began | the person's interval: 1, 3, 6 (default), 9, 12 or 24 hours | how fresh proposals are is the person's call; a check that finds nothing new does not run, and one that does costs seconds, so a short interval adds little |
| Something new | a main session last written 30 minutes ago or more, newer than the last check; or the memory folder changed; or never checked | a finished session is the unit of a habit |
| Memory pressure | Normal | never compete for memory |
| Load | 1- and 5-minute averages under half the logical cores; ignored once a check has been due for 24 hours | the 5-minute 27.00 measured today would hold it; the deadline keeps a busy Mac from never being checked |

Chosen over load-only-for-pausing: one sample showed long busy stretches, and a check started into
one would pause and resume repeatedly; the deadline bounds the gap at the interval plus 24 hours.
Risk 3 measures it. A changed interval applies from the next 60 s look.

**Budget.** One thread at macOS background quality of service. Between files and every 5 s it
rechecks pressure and, before the deadline, the 1-minute load, and pauses within 5 s when one
fails, resuming from the next file. It reads only files whose size or change time differs from the
ledger, at most 100 MB added to the app's memory; lines over 4 MiB are skipped and counted. Check
now ignores load. Nothing runs while the app is closed.

**What it reads.** Session files by `d55c209e`'s folder and file rules. Fields: `d55c209e`'s, plus
`turn_duration.durationMs`; hook attachments' `hookName` and `durationMs`; each tool call's name,
id, time and `run_in_background`; each tool result's id, time and length; whether a user record is
a typed message (first characters compared, then dropped); a keyed hash of each Bash command,
under a key drawn from the operating system's random source per check and never stored, compared
only within one file. A tool, hook or subagent name outside `[A-Za-z0-9_.:-]{1,128}` becomes
`other`. The memory index's lines and bytes. Never kept, logged or shown: message, command, tool
or error text, a path read from a session file, a full session id. Errors name one of `reason.*`.

**The ledger.** App data, `harness-improve/<SHA-256 of the repository's real path>/`, mode 0700,
deleted when the repository leaves the app's list:

- per session file: SHA-256 of a per-install salt and the full session UUID plus the subagent file
  name; size; change time; day; main or subagent; the first 8 hex of the session id; turns, typed
  messages, tool calls, context per turn in 25K buckets, each kind's figure, and the five largest
  instances (tool or hook name, time, figure);
- per check: time, files read, and `load`: index bytes and lines, Claude Code's always-loaded
  instruction bytes (the rule at `harness-setup.ts:116-120`), Codex's when it reads this repository;
- per Keep: time, kind, file, bytes added or removed at session start, figure name, and the
  starting point's mean, deviation and session count;
- `findings.json`, rebuilt by every check: kinds, counts, figures, short ids, times, names; for a
  memory line only file name, line number and the line's SHA-256 (the line is read again on open);
- `dismissed.json`.

Retention is the person's (Settings, `harnessRetention*`): 30 days, 120 (default), a year, or Off,
which keeps no row once its session file is gone. **Delete** removes the rows and Keep history;
proposals still come from the session files Claude Code keeps. The same panel shows Claude Code's
own `cleanupPeriodDays` read-only (`claudeRetention`). The first check backfills from every session
file that still exists.

**Nothing is written until Keep.** The check can write only the ledger. It sends nothing; no
notification, toast, sound or card announces it.

### Proposals

| Proposal | Raised by | Figure per session (`figures.*`) | Weekly cost |
|---|---|---|---|
| New task, new session | main sessions past 150K context or 15 typed messages | context past 150K per turn, averaged over its turns | tokens past 150K, all turns |
| Read only the part you need | tool results over 15,000 characters | such results | each result's tokens (the context rise at the next turn) times the turns that carried it until a compaction or the end |
| Reuse a command's output | a Bash command run a third time or more in one session | third and later runs | minutes of those runs |
| Brief subagents narrowly | subagent runs over 80 tool calls | tool calls per subagent run | context tokens of turns after the 80th call |
| Run long commands in the background | Bash or Agent calls over 180 s, not `run_in_background` | minutes past 3 in such calls | minutes past 3 |

**Raising and ranking.** A kind is raised when its pattern shows in 2 sessions or more in the last
7 days (subagent runs count by the session that started them) and its net share is 2% or more. Net share is the weekly cost's share minus the
habit note's: its index line's bytes ÷ 4 × the last 7 days' turns ÷ their context tokens. Ranked by
net share; at most three show, each keepable at once, and the rail count is how many show. An
offered proposal whose pattern falls under the bar at a later check is withdrawn.

**Starting point on the proposal.** Until 3 sessions lie after a kind's trigger window, its
proposal carries `learning.line` and `learning.hint`: a Keep before then is allowed and will read
`verdict.notEnough`. The count is of sessions, the binding constraint.

**Held.** No proposal for a kind while `atlas-<kind>.md` exists in any form, or while the index is
at 200 lines or 25,000 bytes or the new line would reach either (`noticed.overLimit` instead).

**Keep** writes in order, index last: (1) create `atlas-<kind>.md` with `create_entry_atomically`,
refusing any existing name, file or link; it holds `---`, `name`, `description`,
`metadata: type: feedback`, `---`, a blank line and the body, from `rules.<kind>.*` in the app's
language; (2) append `- [<name>](atlas-<kind>.md) — <description>` to the index by `d73dd377`'s
swap write, a version first. If (2) refuses or fails, the note is compared with what Atlas wrote and
renamed into the versions folder; both files end as before (`error.changedSince` or
`error.writeFailed`). The Keep row freezes the starting point. **Undo** reverses in that order: the
index by the swap write (`error.undoChanged` when Atlas's line is gone), then the note, renamed
into the versions folder only if its bytes are still the ones Atlas wrote. A note the person
edited is never moved or removed, by Undo or by a rollback: only the index line goes, and
`error.noteEdited` says so (`d73dd377`). Under managed settings, Copy replaces Keep.

**Dismiss** asks once. **Not now** hides it until its net share reaches 1.5 times its share then; a
second Not now on one kind doubles that kind's bar to 4%. **Never for this** stops that kind for
this repository. What this read lists both with **Restore**.

**Notices** (collapsed, uncounted): a hook averaging over 200 ms over 5 runs or more
(`noticed.slowHook`); an index at the load limit (`noticed.overLimit`).

### Verdicts

A kept change is judged once. Its starting point is the up to 20 sessions before the Keep,
outside the trigger window, within 30 days: mean *m*, deviation *s*, count *nb*; fewer than 3
reads `verdict.notEnough` for good, with no removal proposal. Its after window is the sessions
started after the Keep, *na*. It is judged at the first check where *na* reaches 15, or 28 days
after the Keep with *na* of 3 or more; until then `since.watching` with `CountPips`; 90 days with
*na* under 3 reads `verdict.notEnough`. The band is *m* ± *t*₀.₉₇₅,*nb*−1 · *s* · √(1/*na* +
1/*nb*): an after mean below it reads `verdict.helped`, inside `verdict.same`, above
`verdict.worse`; *s* = 0 reads `verdict.noSpread`. A note the person edited is still judged, marked
`since.edited`.

### Since you started

Replaces the earlier trend and "healthy" text. From the first check, in this order:

- **Your figures, week by week** (`since.weeklyTitle`), the anchor: one row per kind raised at any
  check (`figures.*`), the first column `since.startingPoint` (the first check's backfilled week),
  then one column per week (`since.week`), each cell that week's figure per session (`—` with no
  session), a tick where a Keep fell (`since.tick`). Each column head says how many sessions it
  averages, a subagent run counted as its session (`since.sessions`); this week under 3 sessions reads `since.fewSessions`. Measured only;
  no cause is claimed.
- **Kept changes** (`since.tableTitle`, `since.col*`): date, change, figure, `since.beforeAfter`
  (after `—` until judged), and `since.watching` or a `verdict.*` with `StateDot`.
- An (i) beside the kept table opens how a change is judged (below).
- One small figure: `since.loaded` with today's bytes. *Cut on 2026-12-15, because nothing read
  them:* `since.change` (the total change since the first check, from any cause) and `since.delta`
  (the sum of Keep rows' byte deltas), which were to show only when negative.

Above them, three tallies of the kept table: kept, helped, watching (`since.tally.*`). Nothing
else is summed; no score, points or streak.

### Header, and explanations behind (i)

The header holds `stage.title`, the `status.*` line and `interval.trigger`, a button that opens a
popover: `interval.title`, the six `interval.option` choices, `interval.hint`, `interval.switch`
and the switch; a choice saves at once and closes the popover. **Check now** is a button on the
status row beside the trigger. A shown time is never later than now: under a minute reads
`status.checkedJustNow`. Inline text keeps only facts:
proposals, figures and states. Explanations sit behind small (i) buttons named `info.label`, each
opening a popover:

| (i) beside | Popover title | Body |
|---|---|---|
| the status line | `info.howChecks.title` | `info.howChecks.body` |
| `learning.line` | `info.startingPoint.title` | `learning.hint` |
| the kept-changes table | `info.verdict.title` | `info.verdict.body`, `since.honesty` |
| the status line, second | `info.whatRead.title` | `read.sessions`, `read.memory`, `read.git`, `read.kept` or `read.keptOff`, `read.settings`, dismissals with Restore |

The rail item opens Harness's arrival tab, which is Improve while it is drawn
(`docs/specs/2026-12-11-harness-four-tabs.md`); the Improve tab carries the same count.

## Slice 2 — removal, memory, and the tree

1. **Removal proposals** for No change or Worse (`kinds.removeRule.*`), counted in Since you
   started as "tried, removed"; a removed kind returns only at 1.5 times its cost. Not enough
   history never proposes removal.
2. **Memory lanes** of the 2026-11-27 text (moved paths, index repair, unlisted and stale notes),
   ranked after session proposals by bytes cost; `since.exact` rows; exact bytes not loaded since a
   removal (the first negative `since.delta` was cut on 2026-12-15).
3. **The first Helped glows once** (a token from the success ramp, one bloom on
   `--motion-expressive`; reduced motion shows "Helped" still).
4. **A harness tree** of kept changes, verdicts and real unlocks: a personal rule reading Helped
   unlocks Later 2; New task, new session reading No change unlocks Later 1. Selecting a node
   draws its weekly figure.
5. Its criteria: a removed kind returns at 1.5 times; memory lanes as the 2026-11-27 criteria 2-5;
   the glow plays once and not under reduced motion.

## Flow

1. When a repository is connected in the app, Harness shows `notice.firstCheck`, and the first check
   starts when the conditions hold, with no press. Improve shows `status.never` meanwhile.
2. When a check ends with proposals, the rail's Harness item shows their count; nothing else moves.
3. When the person presses the rail item, Improve opens with up to three proposals, the first open:
   problem, evidence, the diff, `budget.adds`, `effect.habit`, **Keep**, **Dismiss**.
4. When they press **Keep**, Atlas writes as above; the proposal reads `kept.line` with **Undo**,
   the count drops, and the change joins the kept table as Watching, or as `verdict.notEnough`
   when its starting point has fewer than 3 sessions. A first Keep is possible on the first day.
5. When they press **Dismiss**, then **Not now** or **Never for this**, the proposal leaves.
6. When the Mac gets busy mid-check, it pauses (`status.paused`) and resumes later.
7. **Evidence missing or wrong.** A record lacking a needed key makes that figure unknown, and an
   unknown figure raises nothing. A session written in the last 30 minutes waits for the next
   check. A file changed since the check refuses Keep (`error.changedSince`); the next check
   proposes again. A kept note the person edited stays when Undo runs (`error.noteEdited`).
8. When enough sessions follow a Keep, a check judges it and the kept table shows the verdict.
9. When nothing is proposed, Improve shows `stage.nothing` with `status.checked` and `status.next`.
10. When they press `interval.trigger` and pick an interval, Atlas saves it and closes the popover,
    and the next 60 s look uses it; **Check now** on the status row starts one at once.
11. When they press an (i), its popover opens; Escape or a press outside closes it.

## States

| State | Web | macOS app |
|---|---|---|
| Any | App-only page (`ce69837e`) | as below |
| No repository connected | App-only page | `harness.noSourceBody`; no check, no count |
| Never checked | App-only page | `notice.firstCheck`, `status.never` |
| Waiting, checking, paused, off | App-only page | `status.due`, `status.checking`, `status.paused`, `status.off`; `interval.trigger` |
| Interval popover | App-only page | `interval.title`, six `interval.option`, `interval.hint`, `interval.switch`; closes on a choice. `action.checkNow` is on the status row |
| Explanation popovers | App-only page | (i) named `info.label`; `info.howChecks.*`, `info.startingPoint.title`, `info.verdict.*`, `info.whatRead.title` with the bodies in the table above |
| Starting point short | App-only page | `learning.line`, `learning.hint` on the proposal, which is keepable and counted |
| Proposals | App-only page | up to three `kinds.*` with `kinds.longSession.limit` on its own, `proposal.*`, `evidence.*`, `change.newNote`, `budget.adds`, `effect.habit`, `action.keep`, `action.dismiss`; `proposal.more`; rail `badge.label` |
| Dismissing | App-only page | `action.notNow`, `action.notNowHint`, `action.never`, `action.neverHint` |
| Kept, undone | App-only page | `kept.line`, `action.undo`, `kept.undone` |
| Nothing to review | App-only page | `stage.nothing`, `status.checked`, `status.next`; no count |
| Since you started | App-only page | `since.weeklyTitle`, `since.startingPoint`, `since.week`, `figures.*`, `since.tick`; `since.tableTitle`, `since.col*`, `since.beforeAfter`, `since.watching`; `since.empty` before any Keep; `since.loaded`; `since.tally.*` |
| Judged | App-only page | `verdict.helped`, `verdict.same`, `verdict.worse`, `verdict.noSpread`, `verdict.notEnough`, `verdict.band`; `since.edited` |
| Notices | App-only page | `noticed.title`, `noticed.slowHook`, `noticed.overLimit` |
| What this read | App-only page | its (i) popover: `info.whatRead.title`, `read.*` (`read.keptOff` when retention is Off), Restore |
| Settings › Stored on this computer | App-only page | `harnessLabel`, `harnessSwitch`, `harnessCaption`, `harnessSize`, `harnessRetention*`, `harnessOffCaption`, Delete, `harnessDeleted`, `harnessFailed`, `claudeRetention` or `claudeRetentionDefault` |
| Several memory folders, the chosen one not found, or one found where not every place could be read | App-only page | `folders.title`, `folders.chosenNotFound` or `folders.othersUnread`, `folders.row`; proposals wait for a choice |
| Empty | App-only page | `empty.title`, `empty.body`; no count |
| Partial, failed | App-only page | `partial.body` with `reason.*`; `error.folder` |
| Write or undo refused | App-only page | `error.changedSince`, `error.writeFailed`, `error.undoChanged`, `error.noteEdited` in the proposal or row; the person's bytes unchanged |
| Managed settings | App-only page | `managed.body`; Keep replaced by `action.copy` |
| Windows | App-only page | `windows.body`; no check |
| Largest measured | App-only page | 274 session files, 2.9 GB, one of 603 MB (2026-11-27): first check newest first |

## Copy

Keys are in `messages/<locale>/harnessImprove.json` and, for Settings,
`settingsPrivacy.json` `storedHere.*` (en, ko, ja, zh). New or changed in slice 1 (the table shows
ICU `other` forms):

| Key | Where | English |
|---|---|---|
| `notice.firstCheck` | Harness, before the first check | Harness checks Claude Code's memory and sessions for this repository on this Mac, in the background, and keeps numbers only. Nothing is sent. Settings › Privacy · data turns it off and sets how long numbers stay. |
| `stage.title` | header | Improve what your agent reads |
| `status.never` / `.checked` / `.checking` / `.paused` / `.due` / `.off` | header | Not checked yet. The first check starts once your Mac is not busy. / Checked {time} / Checking · {done} of {total} files / Paused while your Mac is busy · {done} of {total} files / A check is due and waits until your Mac is less busy. / Background checks are off. |
| `learning.line` / `learning.hint` | proposal | Measuring your starting point · {count} of {total} sessions / Atlas needs {n} more sessions after {date} to measure your starting point. Keep it now and it will read Not enough history to judge. |
| `proposal.more` / `.scopePersonal` / `.costTokens` / `.costMinutes` | proposal | {count} more after these, ranked lower / Only you · Claude Code memory on this Mac, not committed / {share} of your context tokens in the last 7 days · {tokens} / {share} of turn time in the last 7 days · {minutes} |
| `kinds.longSession.title` / `.problem` / `.limit` | proposal | New task, new session / {count} of {total} sessions grew past 150K tokens of context or 15 messages from you; the largest reached {context} over {messages} messages. Every answer re-reads the whole context, so each new task in a long session costs more. / A note can only make the agent suggest a new session; starting one is up to you. |
| `kinds.bigOutput.*` | proposal | Read only the part you need / {count} tool results over 15,000 characters were read whole in {sessions} sessions; the largest was {size} from {tool}. Each stays in context for every later answer. |
| `kinds.repeatCommand.*` | proposal | Reuse a command's output / In {sessions} sessions a command ran three times or more; the runs after the second took {minutes}. Atlas compares commands without keeping them, so open a session to see which. |
| `kinds.wideSubagent.*` | proposal | Brief subagents narrowly / {count} subagents made more than 80 tool calls; the largest made {calls} and reached {context} of context. |
| `kinds.longCall.*` | proposal | Run long commands in the background / {count} Bash or Agent calls held the session for more than 3 minutes, {minutes} in all; the longest took {longest}. Calls already in the background are not counted. A call's time includes any wait for your permission, which Claude Code does not record apart. |
| `evidence.title` / `.row` / `.rowSubagent` | proposal | Where it happened / Session {session} · {time} · {figure} / {agent} in session {session} · {time} · {figure} |
| `change.title` / `change.newNote` | proposal | The change / New note {file} and one line at the end of the index |
| `budget.adds` / `effect.habit` | proposal | +{bytes} at every session start / After you keep it, Atlas compares this figure in your next sessions with the ones before and tells you whether it helped. |
| `action.*` | buttons | Keep / Dismiss / Not now / Shown again only if it grows by half / Never for this / Not proposed again for {target} / Undo / Check now / Copy |
| `kept.line` / `kept.undone` | proposal | Kept {time}. Atlas wrote {file} and saved its earlier version. / Put {file} back as it was. |
| `figures.*` | Since you started | Context past 150K per turn / Tool results over 15,000 characters per session / Commands run a third time or more per session / Tool calls per subagent run / Minutes past 3 in Bash or Agent calls per session |
| `since.title` / `.weeklyTitle` / `.startingPoint` / `.week` / `.tick` | Since you started | Since you started · {from} to {to} / Your figures, week by week / Starting point / Week of {date} / Kept {title} on {date} |
| `since.tableTitle` / `.colDate` / `.colChange` / `.colFigure` / `.colBefore` / `.colStatus` / `.beforeAfter` | kept table | Kept changes / Kept / Change / Figure / Before → after / Status / {before} → {after} |
| `since.watching` / `.edited` / `.empty` / `.honesty` | kept table | Watching · {count} of 15 sessions / edited by you / Nothing kept yet. A change you keep appears here with its figure before and, once enough sessions follow, after. / Before and after compare your own sessions, not a controlled test: other changes in your work also move these figures. Only bytes at session start are exact. |
| `verdict.helped` / `.same` / `.worse` / `.noSpread` / `.notEnough` / `.band` | kept table | Helped / No change / Worse / Cannot judge: the sessions before did not vary / Not enough history to judge / Usual range {low} to {high} · {sessions} sessions after |
| `since.loaded` / `.change` / `.delta` | Since you started | Loaded at every session start: {bytes} / {change} since {from}, from any change / {delta} from {count} Keeps |
| `noticed.title` / `.slowHook` / `.overLimit` | notices | Noticed, nothing to keep / {hook} took {average} on average over {runs} runs; all hooks took {share} of turn time. Guardrails or Checks shows the settings file that runs it. / Claude Code loads the first {lineLimit} lines or {byteLimit} of the index; from line {line} on, nothing is loaded. |
| `read.sessions` / `.memory` / `.git` | What this read popover | {sessions} sessions and {subagents} subagent runs from {from} to {to}, in {folders} / {notes} notes in {path} / Git history at {commit} |
| `read.kept` / `read.keptOff` | What this read | Not kept: what you or the agent wrote. Numbers stay {days} days on this Mac, also after Claude Code deletes a session. / Not kept: what you or the agent wrote. Numbers go when Claude Code deletes their session. |
| `read.settings` / `.dismissed` / `.restore` | What this read popover | How long numbers stay, and Delete, are in Settings › Privacy · data. / {count} dismissed / Restore |
| `interval.trigger` / `.title` / `.option` / `.hint` / `.switch` / `.saved` | header, interval popover | Checks every {hours} hours / How often to check / Every {hours} hours / A check runs only when there is a new session and the Mac is idle. It takes a few seconds. / Check in the background / Saved |
| `info.label` | (i) buttons | About this |
| `info.howChecks.title` / `.body` | popover | How a check works / Atlas checks this repository's Claude Code memory and sessions on this Mac at the interval you choose, when a session has ended and the Mac is idle, or within a day of a check falling due even when it is busy. It keeps numbers and names only, never what you or the agent wrote, sends nothing, and changes no file until you keep a proposal. |
| `info.startingPoint.title` | popover | Your starting point |
| `info.verdict.title` / `.body` | popover | How a change is judged / Atlas compares the sessions after you kept a change with up to 20 sessions before it, leaving out the week that raised it. It judges once, after 15 sessions or 28 days, and only outside the usual range of the sessions before. |
| `info.whatRead.title` | popover | What the last check read |
| `badge.label` | rail | {count} changes to review in Improve |
| `reason.*` | in `{reason}` | not found / no permission / not a regular file / could not be read |
| `empty.*` / `windows.body` | body | Nothing from Claude Code for this repository yet / Atlas looked in {paths} and found no memory notes and no sessions from the last 30 days. Claude Code writes both there as you work here. / Improve checks on macOS only, because it reads this Mac's load to stay out of your way. |
| `error.changedSince` / `error.noteEdited` / `agent.failed` | proposal, kept row | {file} changed after the check, so Atlas did not change it. The next check proposes from its current lines. / You edited {note} after Atlas wrote it, so Atlas left it in place and removed only its index line. / {agent} did not finish: {reason}. Other proposals are not affected. |
| `storedHere.harnessLabel` / `harnessSwitch` / `harnessSize` / `harnessRetention` / `harnessRetention30` … `Off` / `harnessOffCaption` | Settings | Harness history / Check connected repositories in the background / {size} for {count} repositories / Keep numbers for / 30 days · 120 days · 1 year · Off / Off keeps no number once Claude Code deletes its session file. |
| `storedHere.harnessCaption` | Settings | Numbers from Claude Code's sessions and memory for each connected repository: counts, sizes, times, short session ids, and tool and hook names. When you keep or undo a change, Harness also saves MEMORY.md as it was, text included, for at least 90 days. Harness uses the numbers to propose changes and to show in the Improve tab what your kept changes did. All of it stays in the app's data folder, where anyone who can read your user account's files can read it. Delete removes the history and those copies; proposals still come from the session files Claude Code keeps. |
| `storedHere.harnessDeleted` / `harnessFailed` / `claudeRetention` / `claudeRetentionDefault` | Settings | Deleted Harness history. Proposals still come from the session files Claude Code keeps. / Could not delete Harness history. Try again. / Claude Code deletes its session files after {days} days. That is your Claude Code setting; Atlas does not change it. / Claude Code deletes its session files after 30 days, its default. Atlas does not change it. |
| `rules.<kind>.name` / `.description` / `.body` | written on Keep | as in the catalogue: newSession, readParts, reuseOutput, briefSubagents, backgroundCalls |

Moved or removed in this revision: `stage.body` (now `info.howChecks.body`), `read.title` (now
`info.whatRead.title`), `read.switch` (now `interval.switch`), `read.switchHint` (now
`interval.hint`). Slice 2 keys already in the catalogue: `kinds.movedPaths|index|unlisted|staleNote|removeRule.*`,
`change.lines|deleteNote`, `effect.memory|remove`, `budget.removes`, `proposal.costNone`,
`evidence.rowNote`, `since.exact`, `noticed.gone|similar`. Removed: `web.*`, `trend.*`,
`healthy.*`, `watch.*` (now `verdict.*`), `since.now`, `evidence.hint` (unverified), and the live
run's keys.

## Edge cases

- **Zero, one, largest.** No sessions and no notes: Empty. One session: nothing raised (two are
  needed). Largest measured: 274 files, 2.9 GB, one of 603 MB; the first check reads newest first.
- **First run.** The first check backfills from every session file that exists and fills the
  Starting point column. A raised kind is keepable on day 1. With `cleanupPeriodDays` 7 no session
  lies before its trigger window, so a day-1 Keep reads Not enough history to judge for good;
  waiting for 3 more sessions (about a week here, as `learning.hint` says) makes it judgeable.
- **Hangul.** The index here is Korean; a Korean app writes Korean habit notes; bytes are UTF-8;
  names compare in NFC; only the appended line changes.
- **Retention.** Claude Code deleting a file keeps its row for the chosen retention; Off drops it;
  Delete leaves proposals working and Since you started empty until the next check.
- **Moved, renamed, unreadable.** A moved checkout is a new real path and a new ledger; an
  unreadable file is Partial.
- **Two edits at once.** Claude Code writing the index between check and Keep refuses the Keep and
  removes the created note; the swap write's remaining gap is Risk 3 of the 2026-11-27 text.
- **Sleep, offline.** After sleep the 60 s look resumes; offline changes nothing.

## Out of scope

- Editing Claude Code's `cleanupPeriodDays` from Settings: another product's setting, needing its
  own record (Later 4).
- Settings, agent-file and hook writes: no writer exists (Later 1, 3).
- Repository instruction files as a target (`aa764ca0`'s dissent) until a personal rule helps
  (Later 2).
- Codex sessions and memory; repositories not connected; checks while the app is closed.

## Acceptance criteria (slice 1)

1. **The moment, and growth felt.** On the owner's Mac: a capture of Harness before the build; then
   the installed app with the repository connected, `notice.firstCheck` visible, and no press.
   After the first check a recording shows them pressing the rail count and landing on Improve;
   within five seconds they say what Atlas is measuring, name the top proposal's problem and its
   starting point, and say nothing changed yet; then they keep a proposal on that first day. In the
   same app, `pnpm harness:seed-ledger` seeds a synthetic four-week ledger into the app data folder
   and a recording shows the verdict moment. The build adds that script to the command table in
   `docs/DEVELOPMENT-CHECKS.md`. The pull request quotes them (installed-app walk).
2. **It runs only when it should.** Until a repository's notice has rendered once, no file under a
   config home is opened, including for a repository connected from the agent panel's
   `connectSource` and one connected before the update (open-call log). With a fake clock, load
   source and file times, for each interval of 1, 3, 6, 9, 12 and 24 hours (6 when unset): no
   check before 2 minutes, within the interval, with nothing new, at pressure Warning, or with
   either load at half the cores or more until the check has been due 24 hours, then one starts;
   a changed interval applies from the next look, not to a check already running; it pauses
   within 5 s of load rising
   before the deadline and of pressure rising after it, and resumes at the next file; switched off,
   no file under a config home is opened (open-call log); the thread's class reads background
   (`src-tauri/src/harness_improve/tests.rs`).
3. **It stays out of the way.** Over a generated fixture of the largest shape (274 files, 2.9 GB,
   one of 603 MB) on the owner's Mac, the first check adds at most 100 MB to peak footprint and 60 s
   of CPU, and a check after one new 10 MB file 2 s; `powermetrics` shows its time in the background
   class. The pull request reports each figure and keeps the generator as a `pnpm` script.
4. **The right proposals.** Over `tests/fixtures/harness-improve-sessions/`: each threshold just
   under and over (150,000; 15 typed messages; 15,000 characters; a third run; 80 calls; 180 s for
   Bash and Agent, a 200 s WebFetch and a `run_in_background` call not counted); one turn in three
   records counts once; a name `a/b` becomes `other`; a pattern in one session raises nothing; a
   raised kind is keepable at once with `learning.line` counting sessions; a kind is withdrawn when
   its pattern stops; four kinds show three by net share. On the owner's 7 days, counts match their
   script or the pull request names each difference.
5. **Numbers only; no write without Keep.** Sessions planted with a message, a Bash command, a tool
   input and output, a secret-shaped line and a path, and a memory note planted with a secret:
   `no_planted_text_leaves_any_improve_store` finds none in any ledger file, log, error or page
   payload; two checks hash one command differently. After 10 checks every memory and instruction
   file has the same SHA-256 and only the ledger was written.
6. **Keep, Dismiss and Undo.** Keep creates the note with the catalogue's text in the app's language
   (Korean included) and appends one index line; an existing `atlas-<kind>.md`, as a file or a
   link, holds the kind; an index at 199 lines holds it with `noticed.overLimit`; an index changed
   between the note and the line ends with both files as before; managed settings refuse. Undo
   leaves both byte-identical, also after a restart, with the note in the versions folder; Undo of
   a note the person edited removes only the index line and leaves the note byte-identical, with
   `error.noteEdited`. Not now
   returns at 1.5 times; a second doubles the bar; Never stops the kind; Restore brings each back;
   the rail count follows and the rail opens Harness's arrival tab (Rust tests,
   `tests/e2e/harness/harness-improve.spec.ts`).
7. **Ledger, retention, verdicts and Since you started.** A first check backfills from existing
   files and fills the Starting point column; a row stays after its session file is deleted and
   goes at 30 days, 120, a year, or at once under Off; Delete empties the history while proposals
   still come from existing files; Settings shows the size and Claude Code's retention read-only.
   Verdict fixtures: a trigger week that spikes, then ordinary weeks, reads No change, not Helped;
   2 starting-point sessions read Not enough history for good; *s* = 0 reads `noSpread`; *nb* = 3
   uses *t* with 2 degrees of freedom, not 2; 15 results in one after-session do not judge; one
   judgment per change (Rust and unit tests, e2e). *Cut on 2026-12-15 with both deltas, its Rust
   test deleted:* `since.delta` sums Keep rows only; neither delta shows while positive.
8. **Quiet, recoverable, app-only.** A check's end raises no toast, card or notification. Deleting
   `harness-improve/` and checking again rebuilds the same proposals from existing files.
   `/en/architecture/?view=improve` in a browser shows the app-only page
   (`tests/e2e/gateway/app-address-in-a-browser.spec.ts`).

## Risks

1. **The count becomes noise.** Answer: three at most, one per cause, a 2% bar, uncounted notices, dismissals that raise a kind's bar, expiry. Probe: 30 days on, count Improve opens
   and Keeps; a count seen on ten days with no open raises the bar to 5%.
2. **Growth stays invisible for weeks, or day-1 Keeps are never judged.** With 7-day session
   files and about 3 sessions a week, a Keep on the first day has no starting point and reads Not
   enough history for good, and a judged Keep needs 15 sessions or 28 days after. Answer: the week
   by week figures show from the first check, `learning.hint` tells the person how many sessions
   make a Keep judgeable, and Not enough history is said plainly rather than guessed. If the owner
   cannot point at growth in criterion 1, Since you started is redesigned before slice 2.
3. **The load gate rarely opens, a short interval adds load, or Claude Code's format changes.**
   Probe: the pull request logs the gate each minute for two days on the owner's Mac; open under
   10% of awake minutes switches to load-for-pausing only. A 1-hour interval runs only with a new
   finished session and reads only changed files; criterion 3's later-check figure bounds each.
   Format: an allow-list of record types and keys; unknown raises nothing.

## Later

1. **A live nudge for long sessions:** a proposal to add one hook entry under `3b55c4d4` that says
   "context is {n}; start a new session if the task changed". Next when the hook writer ships (none
   in `src-tauri/src/harness_scopes/`), or when New task, new session reads No change.
2. **Repository scope:** a habit rule into an existing `.claude/rules/*.md` or `AGENTS.md`
   (`aa764ca0`), labelled shared. Next when a personal rule reads Helped.
3. **Tokens' findings:** loaded at start by tool server, cache misses, model and effort, money.
   Next after slice 2; settings and agent-file writes need a record.
4. **Edit Claude Code's session retention** from Settings, under its own record. Next when a
   person asks.
5. **A monthly local recap** of three measured facts. Next when three months of ledger exist.
6. **Repeated corrections with the person's agent**, on a press and Send only (`4919ff56`; the
   2026-11-27 text, commit `d55ec2e7bd`). Next when its probe finds five corrections in 50.
7. **Codex sessions and memory**, then agent-proposed index shortening.

## Owner question

None. Decided on the owner's words: on once a repository is connected, after a shown notice
(reverse: a first press turns it on); retention 120 days by default, theirs to change in Settings
(reverse: default Off).

## Revisions

- 2027-01-01: a Keep writes only in a memory folder the person was shown or picked. One that the press itself found is shown first
  (`error.memoryFolderFound`) and written in by the next press. A lone folder no longer stands in for the chosen one
  (`folders.chosenNotFound`), nor where a place that may hold another could not be read (`folders.othersUnread`).
- 2026-12-26: the Settings caption said that nothing written is kept, though a Keep and an Undo save `MEMORY.md` as it
  was (section 3's versions); it says so now, and that Delete takes those copies too.

- 2026-11-27: first draft; slices restructured and an independent review applied the same day
  (commit `d55ec2e7bd`).
- 2026-12-11: the owner asked for a background run with no press and an effortless, quiet design.
  The check runs on its own (`a5248290`); the live run is gone; Tokens is folded in; session
  proposals, the three-proposal cap, teaching dismissals, the closed loop, the budget and the
  disclosure were added.
- 2026-12-11: applied three reviews (design, prior art, contract), the lead's read and two owner
  decisions. Growth must be felt: Since you started replaces the trend and "healthy" text, with
  exact bytes only and no score. Retention is Atlas's, set in Settings with Delete; Claude Code's
  shown read-only. Slices split: slice 1 is the check, the ledger, session proposals, Keep,
  Dismiss, Undo and Since you started; verdicts, removals, memory lanes (2 notes here), the glow
  and the tree are slice 2. Baselines exclude the trigger window and are learned before a Keep is
  offered; proposals expire; the load gate has a 24-hour deadline; habit notes are created with
  `create_entry_atomically`, index last, held at the load limit; long calls count Bash and Agent
  only; names are sanitised and Bash hash keys never stored; the web is the app-only page. Rule
  text updated with this change: `.claude/rules/surface-exceptions.md` (sixteenth exception),
  `.claude/rules/local-first.md` promise 3, and `docs/guide/trust.md` in four languages.
- 2026-12-11: owner decision: proposals are keepable as soon as the pattern shows; the starting
  point gates only the verdict, and a Keep without one reads Not enough history to judge for good.
  Verdicts (fixed point, *t* band, 3 sessions on each side) moved into slice 1; removal, memory,
  glow and tree stay in slice 2. One figure per session replaces per-instance units. Since you
  started leads with week by week figures from a starting point; byte deltas show only when
  negative; the Setup line names counts and the last check. Checks wait for the notice to render
  per repository; Undo and rollback never move a note the person edited; `pnpm harness:seed-ledger`
  makes the verdict moment recordable at review.
- 2026-12-11: owner change: the person picks the check interval, every 1, 3, 6, 9, 12 or 24
  hours, 6 by default, from a popover in Improve's header (record `4090ce40`, extending
  `a5248290`'s 20 hours); the 24-hour load deadline counts from when a check fell due.
  Explanations moved behind (i) popovers: how a check works, the starting point, how a change is
  judged, and what the last check read; inline text keeps only facts.
- 2026-12-11: owner chose direction B for Harness (`docs/specs/2026-12-11-harness-four-tabs.md`,
  which owns Improve's layout, before-first-check block and new copy). Here: Check now leaves the
  interval popover for the status row and a choice closes the popover; a shown time is never in
  the future; `status.nothing`, `interval.saved` and the Setup line (`setupLine.*`) are removed;
  `noticed.slowHook` and `windows.body` drop the Setup and Architecture names;
  three tallies head Since you started; the rail opens the arrival tab. The check, ledger,
  proposals, Keep, Undo, verdict and notice-gate contracts are unchanged.
- 2026-12-12: a pattern counts sessions, not subagent runs, matching `windows.looksForNote`; the
  evidence table takes each session's largest row before a second row of one session; each weekly
  column names its session count and this week under 3 sessions is too early to read.
- 2026-12-15: `since.change` and `since.delta` are cut, because nothing read them; criterion 7
  loses its delta clause, whose Rust test was deleted with them, and Later's memory lanes no longer
  name the first negative `since.delta`.
