---
title: "Running: the tab where you follow the work your agents do"
doc_type: spec
status: draft
area: agents
date: 2026-12-21
decisions: []
---

# Running: the tab where you follow the work your agents do

**In one minute.** The board at `/work-status` gets its own tile, **Running**, between Needs input
and Review. It stops being a wall of worktree cards. On the left is one row per agent session; on
the right, the selected session's work, led by **the parts of the map it is changing**, which no
terminal and no session list can say. This computer is one row at the top of the list. Atlas is an
AI development environment (the owner, 2026-12-21; an internal word, never shown, `4ec978df`):
this tab is where agent work is followed, and in later slices reviewed, started and answered.

## Skeleton, provisional

The owner widened the scope on 2026-12-21: three subjects of equal standing (every agent running,
every worktree, this computer), each to be seen and managed, ordered by what people running agents
need. Research on those needs is under way. **This section replaces the flow, states, slices and
criteria below, which describe the narrower first draft and are rewritten once it returns.** The
name, the problem reading of the screenshot and slice 1's parts (a) and (b) stand.

### The moments

Marks: **K** known (the owner's words, or counted), **R** reported by users of other tools and read
in 2026-12, **A** assumed, **U** unknown. The first mark is for the question, the second for whether
Atlas has the facts, the third for whether the act exists.

| Moment | The question | Answered by | The act that follows | Marks |
|---|---|---|---|---|
| 1. Start several | Where does each go, and is it running? | agents, worktrees | start in a new worktree | K · K · needs a yes |
| 2. Glance while they work | Is each one moving, and on which part? | agents | none; look away again | K · K, on macOS · none needed |
| 3. One needs me | Which, and for what? | agents | go to Needs input, answer there or in its terminal | K · K for Claude Code, U for Codex · exists |
| 4. One is stuck | Is it thinking, waiting on a build, or gone quiet? | agents, then the computer | go to it; stop what it hangs on | K · A, no agreed sign of stuck · partly |
| 5. One ends | What did it change, and is it finished? | agents, worktrees | review its branch | R · K for files, partly for concepts · needs building |
| 6. Come back | What happened while I was away, what is still alive? | agents, worktrees | pick up at what ended or waits | R · U, Atlas keeps nothing of an ended session · none |
| 7. Two collide | Will these two branches fight? | worktrees | tell one of them, merge in order | K · K, Harness Conflicts reads it · Copy note exists |
| 8. Merge | Is it ready to go in? | worktrees, then Git | merge | K · A, checks and pull request are read elsewhere · outside this tab |
| 9. Clean up | What is finished and only taking room? | worktrees | clean up merged, give disk back | K · K, but disk is not read · cleanup exists, disk needs a yes |
| 10. The computer slows | Who is using it? | the computer, then its agent | stop a server or leftovers | K · K · decided, not built; nothing returns CPU from a build |
| 11. A port is taken | Who has it? | the computer | stop that server | A · U outside agents · decided under agents only |

### What this Mac says (counted 2026-12-21, read only: times and counts, no text)

- **One conversation at a time, many helpers.** Since 2026-12-07 the owner typed twice or more into 9
  sessions of this repository, and in the median hour into one, never more than two. Those and other
  sessions ran 520 subagents: when one started, a median of 5 were at work, 14 at the 90th
  percentile, 18 at most. Only 103 had a worktree of their own on record. So a list of sessions alone
  hides nearly everything at work: **helpers must be lines**.
- **They come back fast.** From an agent's last record to the owner's next message: median 1.5
  minutes, 8.5 at the 90th percentile (402 messages). Coming back after hours is the rare case here.
- **Merging is constant.** A median of 25 merges a day, 57 at most; first commit to merge took a
  median of 0.4 hours; when a branch began, a median of 4 were open, 10 at most.
- **Not every agent is on the board.** One of the three Claude Code sessions running now is in another
  repository, and the board does not show it.
- **Disk is the largest thing to give back.** Five worktrees hold about 158 GB of Rust build folders
  and 2 GB of packages (folder sums; copies that share blocks may count twice). The owner named 81 GB
  of it on 2026-11-21. No read exists.
- **CPU has no gentle act.** macOS's background priority made test runs 3.9 to 15 times slower under
  load and was dropped ([experiment](../experiments/2026-12-20-local-cpu-fan-load.md)). What helped
  there was running less. So Atlas can say who, and must not promise to calm it.

Limits: one person, one repository, one Mac; sessions whose records do not mark typed text are missed.

### How the complexity is tamed

- **One rule for the head: only what is not normal climbs.** Three equal cells, Agents, Worktrees,
  This computer. Each shows its count or level, and at most one exception (one needs you, one has gone
  quiet; two will conflict; cores full). Calm cells stay quiet.
- **One glance answers three things**: does anyone need me or look stuck; which part of the system each
  is changing; is the computer short of anything.
- **One press answers who and what**: selecting an agent, helper, worktree or cell fills one side, and
  the same accent marks its worktree, its share of the computer and its concepts on the map.
- **A second press acts**, always on the row that owns the thing, after a question that says what is
  lost and what comes back; the next read says what really happened.
- **The list holds everything once.** Under each agent, its helpers; a helper with its own worktree is
  one line, not two. Then worktrees nobody holds, unmerged first, merged last. Nothing folded away.
- **Left out**: conversation text, live command lines, progress percentages, an hour lane, typing into
  an outside terminal. Left out until research speaks: usage limits, pull request and check state.

### Build order: each step stands alone and can be shown

1. **Who is working, and on which part** (moments 2, 3, 4): the tile, the list with helpers and all
   worktrees, the map-led side, the head from reads that exist. One new read: names of changed files.
   Shown to the owner: with real sessions, they say in ten seconds who moves and what each changes.
2. **What just ended** (5, 6): ended work stays in place with what it changed and a door to review it.
3. **Who is using the computer** (10, 11): per agent, then ports and the two decided stops.
4. **Every worktree in full** (7, 9): conflicts from the existing read; disk and removal if approved.
5. **Every agent on this Mac** (2), if approved: those in other repositories, with name, state, load.
6. **Manage agents** (1, 4), if approved: open, end one that rests, start one in a new worktree.

Step 5 moves up to second if the owner says yes: Rust already finds those agents and drops them.

### What the research has to settle

| Question | What it decides |
|---|---|
| Which moment costs people most: waiting unseen, stuck unseen, or ended unseen? | the first words of a row, and steps 1 to 3 |
| How do people tell working from stuck, and after how long? | the sign and the minutes before amber (10 for a helper today, a guess) |
| Many equal sessions, or one lead with helpers? | whether the list groups by session, as this Mac says |
| On return, what is read first: the change, a summary, the checks? | whether the map really leads the side |
| Do they stop agents from outside, and what did they lose? | step 6's rule for ending one |
| What slows their machine, and how often do ports or disk stop them? | the weight of the computer's cell, and step 3 against 4 |
| Do they watch usage limits, pull requests and checks in the same place? | whether either comes back in |

## Problem definition

**Whom, when.** A developer with three to twelve Claude Code or Codex sessions in worktrees of one
repository on one Mac (core person of `1c8b10e1`), at two moments: a glance between two handovers,
and the return after an agent stopped. The screen must answer, in this order:

1. **Is each session still moving, and on what?** Its state, its last change, its subagents.
2. **Which part of my system is it changing?** Concepts, not a list of paths. Only Atlas can say.
3. **What is left where an agent has finished?** Unmerged work with nobody on it.
4. **Can this computer take one more?**

It does not answer "what does it need from me" (Needs input), "is this change right" (Review) or
"what do I commit" (Git). What it should make Atlas remembered for: you see which part of your
system each agent is changing, while it is changing it.

## Person and moment

The owner opened the Agents tab on 2026-12-21 and said it is observation, not agent setup, that
the two must be separate tabs, that a planner should name and redesign the observation one, and
that being an AI development environment must be its core. Their screenshot, a 3444 × 2150 pixel
window: three sessions, one worktree with no agent. Read against the source:

- **One session is drawn as two cards.** Both blue cards are Claude Code 1; only one carries its
  name. The person has to work out that two cards are one agent.
- **The cards hold almost nothing.** Two of three say there is no commit since `main`; the third
  lists `main`'s five newest commits, which that session need not have made. Everything below the
  cards, more than half the window, is empty. No card says what part of the system is changing.
- **The computer contradicts itself.** 17.8 of 18 cores in use stands beside "Room to spare".
- **The hour trace is blank.** Load is read only while the page shows, so for someone who glances
  the hour is always a gap. This is structural, not a first-run effect.
- **Four header actions** (arrange switch, clean up, choose folder, agent setup) outweigh the title.

Observed only in one screenshot and the owner's words; no other person has been watched here.

## Today

Lines are of commit `74710f301e`; the lead is editing some of these files.

- The page draws rooms per worktree with a By folder / By session switch
  (`src/views/work-status/ui/WorkStatusPage.tsx:320-343`, `:365`); worktrees with no agent fold
  into one line (`:232`); clean up, choose and setup sit in the header (`:333-341`).
- The verdict reads load average and memory pressure, never cores in use
  (`src/shared/lib/work-status/signals/computer-verdict.ts:128`), so a sudden full load reads calm.
- **Already sent to the page and drawn nowhere:** each session's model, running subagents and tool
  uses per 20 seconds (`src/shared/lib/work-status/tauri-work-status.ts:89-98`;
  `src/widgets/workshop-tower/ui/ModelsInUse.tsx` returns null).
- Per worktree the page has commit subjects and up to 60 uncommitted file names (`:60-73`). It has
  **no names of files already committed on the branch**.
- Which capabilities cite a path is already answered in Rust and used by Review
  (`src-tauri/crates/folder-answers/src/evidence/cited_by.rs:10`, hook `useCitingCapabilities`).
  Unverified lines carry the paths they name (`tauri-recorded-unknowns.ts:17`). A concept opens on
  the map through `topologyFocusAddress`.
- Review holds nothing of unmerged work in another worktree (`docs/features/change-briefing.md`).
- Rail label room: a 64 px rail and an 11-character English label ("Needs input") in use.

**Acting on a session: what exists and what does not**

| Act | Today | New work |
|---|---|---|
| Open, answer | Only a conversation Atlas runs, only while a card waits; it lives inside its screen (`src/features/agent-attention/model/chat-waits.ts:12`) | A door from the row to any live Atlas conversation |
| Start | The agent docks work in the open folder. The workarounds fix makes a worktree and runs an Atlas conversation in it (`docs/features/map/agent-panel.md`, Fix sessions) | Starting any task in a worktree |
| Stop | Stop in Atlas's own conversation. Never an agent program outside it (`ed30a160`) | None for outside sessions, by decision |
| Send to Review | Nothing | Review reading one unmerged branch |
| Terminals in Atlas | Five decisions (`d3de3e43`, `d966966e`, `96633169`, `01b5d13d`, `634c89c3`), **none built**: no terminal code in `src-tauri/`, unused copy removed 2026-12-15 | All of it |

**Is watching enough? No.** The 2026-12-01 problem definition names it as what hurts most: Atlas
sees agents, the person acts on them elsewhere. But all three sessions in the owner's screenshot
ran in outside terminals, which Atlas may not type into or stop. So the first act worth building
serves those too: judging what they changed. That is why the first slice leads with the map and
Later 1 is review, before start and answer.

## Patterns that already worked

| Pattern | Mechanism, why it worked | How it fails | Atlas borrows | New in Atlas |
|---|---|---|---|---|
| [Agent view in Claude Code](https://code.claude.com/docs/en/agent-view) (read 2026-12-21) | One row per session, grouped by state, one status line, peek before opening | One tool, no machine load; a row says what the agent says, not what it touches | One row per session, state first | The row's subject is the concept being changed; Claude Code and Codex together |
| [VS Code Agents window](https://code.visualstudio.com/docs/agents/run/agents-window) (read 2026-12-21) | A list checks status and change size; selecting opens the work beside it | Change size says how much, never what | List left, work right, one selection | The work side starts at the map |
| [Copilot session tracking](https://docs.github.com/en/copilot/how-tos/use-copilot-agents/coding-agent/track-copilot-sessions) (read 2026-12-21) | A session links to its commits and back | Long logs nobody reads | A path from session to changes | Works before anything is pushed |
| Needs input, Atlas's own screen | A 27 rem list and a stage beside it from 1100 px, under the row below that (`src/views/for-you/ui/ForYouView.tsx:34`, `:476`) | Two screens that look alike blur | The same frame and keys, so one habit serves both | No decision is asked here |

The thing to beat is `claude agents`, free and already open. A better list loses to it. Atlas wins
only on question 2, on two tools at once, and on the computer.

## The name

**Running** (Korean, Japanese and Chinese: each language's ordinary phrase for "running"). It is
the only label tested on which every reader opened the tile both to see which sessions still work
and to open one and type to it, in both languages. It pairs with its neighbour: Needs input is an
agent stopped on you, Running is one that is not. It shares no word with Agents.

**Tested, 2026-12-21**: 156 fresh model readers (`claude -p --model sonnet`, no tools or settings),
six at a time per label, on a text rail with the new Agents tile, first click per task, rules
written before each round. **Not tested**: people, icons, the hover hint, a capture. Korean labels
are given by their English gloss.

| Label | See which sessions still work | See which agent uses the CPU | Type to a running session | Verdict |
|---|---|---|---|---|
| Running (en) | 12/12 | 6/12 | 6/6 | **chosen** |
| Running (ko) | 24/24 | 22/24 | 6/6 | **chosen** |
| Observation (ko, the owner's word) | **1/12** | 12/12 | **0/6** | lost: read as a gauge panel of CPU, tokens and logs |
| Observe (en) | 6/6 | 6/6 | not asked | lost: names watching, and 3 of 6 took it for the map too |
| Monitor / monitoring (en, ko) | 12/12 | 12/12 | not asked | lost: readers expected resource gauges; fits question 4, not 2 |
| State of the work (ko) | 24/24 | 17/24 | 5/6 | runner-up; won round 2 by 4 of 36, lost round 3 by 9 of 24; 7 of 24 mixed it with Needs input |
| Work status (en) | 6/6 | 0/6 | 0/6 | lost: 6 of 6 mixed it with Needs input |
| Sessions (en, ko) | 12/12 | 1/12 | not asked | lost: 12 of 12 expected past conversations |
| Work, Tasks (en), work (ko) | 0/18 | 0/18 | 0/18 | lost: read as a to-do list; 18 of 18 would start work there |
| Activity (en) | 0/6 | 1/6 | not asked | lost: a feed of the past |
| Workshop, Running agents | — | — | — | earlier: 0 of 6; 6 of 6 but holds "agent" ([audit](../experiments/2026-12-20-user-facing-term-audit.md), [round 2](../experiments/2026-12-20-rail-words-round-2-and-tree-tests.md)) |

**Where this departs from the owner.** The owner's word was "observation"; this recommends
Running. Evidence: 11 of 12 readers did not open "observation" to see which sessions still work,
none to talk to one, and an environment for agent work should not name its workplace after
watching alone. It would be wrong if people, not models, open "observation" first for those two tasks.

Honest limits: every label, Running included (48 of 48 across four languages), was also said to
overlap with Agents; asked that way readers nearly always name a neighbour. So no label met round 1's
registered overlap line, and Running is chosen on the tasks. For "install Codex and sign in", 108 of
156 opened Harness first and 48 Agents, swinging widely between labels and rounds. Japanese and Chinese passed
the first task 6 of 6 and mostly missed the CPU task (3 of 12 together). No label led readers to
*start* work here except Work and Tasks; when starting ships (Later 2) the name is tested again.

## Problem and alternatives

Cause: the unit is the worktree, a place, while the person's unit is a piece of work an agent is
doing on a part of the system. So one session splits, cards fill with commit subjects, and nothing
says what the work is about.

| Option | Value | Cost | Verdict |
|---|---|---|---|
| Status quo, renamed | the tile stops lying | nothing | lost: questions 2 and 3 stay unanswered |
| The 2026-12-09 tower as drawn: rows on an hour axis, three spaces | question 1 rich, 4 full | three rounds; the hour is a gap for a glancer | lost as the next step; its rows, computer row and reads are kept |
| Terminals first | acts in place | five unbuilt slices; the owner wants agent work out of terminals (2026-12-17) | lost |
| **List and work, led by the map** | questions 1 to 4 on one screen | one more Git read; the rooms leave | chosen |

**What the ontology adds, checked before proposing it** (Atlas's own repository and vault, last 200
merges on `main`, 141 with code): 42 of 141 touched a file some capability cites, a median of one
capability; 30 of 141 changed a file an unverified line names exactly. So about 3 in 10 sessions
here will name a concept. The other 7 must not look broken: they show the folders being changed
and say once that no concept cites those files, which is itself worth knowing. The count of
unverified lines a concept holds is **not** shown: every one of the 33 capabilities has some.

**What leaves, and its new home**

| Leaves | Goes to |
|---|---|
| Room cards, rail and cart, By folder / By session | rows; a session lists its worktrees |
| Base branch's own commits on a session | nowhere: they do not say who made them; `git log` has them |
| Hour trace on row 0 | the computer's own side of the screen, once it holds 5 minutes |
| Merged today | Review › Merged, which already counts it |
| Choose repository folder | the repository's name in the title bar becomes the button |
| Clean up merged | the foot of the list, beside the worktrees it acts on |
| Agent setup | the Agents tile (the change under way) |
| The (i) essay | gone; the reads button stays |

## Flow

1. When the developer presses **Running** or `g w`, Atlas shows the list left and the selected
   row's work right, and selects the row they had last if it is still there, else the first
   session. The title bar holds the name, the repository button, conflicts if any, Needs input N
   if any, and the reads button. No other header action.
2. The list is: **This computer**, one line high; then one row per session, those that need input
   first, then failed, working, finished replying; then **Unmerged, no agent**, three rows and
   Show all. A row does not move while the pointer or focus is in the list.
3. A session row says: its name with tool and number; its state and since when; **the concept it is
   changing** ("Agent work visibility and 1 more concept"), else how many files in which folder;
   when a file last changed. Nothing else. One session is one row however many worktrees it holds.
4. When they select a session, the work side shows, in this order: **On the map**, each concept
   whose files it changed, with its domain, the number of changed files, any unverified line that
   names one of those files, and Show on the map; then one line for files no concept cites, by
   folder; then **Changes**, commits beyond the base and files not committed; then its subagents;
   then its memory and CPU; at the foot, Copy folder path.
5. When a session needs input, its state is amber and opens Needs input on it. Running offers no
   answer and no copy of the question.
6. When a session ends with unmerged work, its row moves to Unmerged, no agent, still selected.
   When it ends with none, the row leaves and the next is selected.
7. When they select This computer, the work side shows the verdict and its cause, cores and memory
   per session with everything else as one line, the fit, and the trace once 5 minutes are held.
8. **When the evidence is missing or wrong:** two sessions share a worktree → both rows say so and
   the changes are shown once, credited to neither; the session is on the base branch → only
   uncommitted files; a read failed → that part says it was not read and keeps nothing invented.
9. When they press Clean up merged at the foot, the existing plan and dialog run (`1607f967`).

**Rulings for the designer.** The hero is the concept being changed, not a metric. One figure per
row at most; if one is drawn, it is tool use over the last hour, which the page already receives.
The work side fills a 2400 px window with columns of its own parts, never with taller rows. Amber
means a person is needed, red a failed session or an overloaded computer, nothing else is coloured.
The readability floors of the tower spec stand (nothing under 11.5 px, no text under 7:1).

## States

The website draws the shared app-only page for this address in every state, so every Web cell is
`Out of scope — the website opens no repository`.

| State | Web | macOS app |
|---|---|---|
| No repository chosen | Out of scope — the website opens no repository | the preview stage, `preview.*`; choose a folder |
| Ungranted | Out of scope — same | the preview stage naming the folder; choosing it grants and reads |
| Reading | Out of scope — same | title bar and list frame; This computer says `computer.verdict.first`; no skeleton figures |
| Not a repository, Git refused, unreadable, Git missing | Out of scope — same | today's failure stages and actions, unchanged |
| Only the main checkout, no agent; or worktrees with no agent and nothing unmerged | Out of scope — same | This computer, then `start.none.title` and `empty.body`; the foot line if worktrees exist |
| No agent, unmerged work left | Out of scope — same | `start.none.title` as one line, then the Unmerged rows, the first selected |
| One session | Out of scope — same | one row, selected; its work fills the side |
| Many (measured: 4 sessions and 14 idle worktrees on 2026-12-20; designed for 12 sessions, 40 at most) | Out of scope — same | the list scrolls under a pinned computer row; Unmerged shows three and Show all |
| Session changed nothing | Out of scope — same | `changes.nothing`, then its subagents and load |
| No map in the folder; or the folder maps another repository | Out of scope — same | `onMap.noMap`; `onMap.otherRepository`; Changes as usual |
| No concept cites the files | Out of scope — same | `onMap.none` with the folders |
| Concepts not read | Out of scope — same | `onMap.unread`; Changes as usual |
| Session list off or unreadable | Out of scope — same | rows by tool and number, state from what is seen running; the title bar says which, as today |
| Load off, or a failed sample | Out of scope — same | no computer row; or `computer.verdict.unread` with no figure |
| Windows, Linux | Out of scope — same | worktrees and agents without names, states or load, as today |

## Copy

English here; Korean goes to the catalogue, since this document holds no Hangul. Namespace
`workStatus` unless named. Every string naming the screen "Agents" (`workStatus`, `forYou`,
`harness`, `nav`, `settingsGathered`, `searchWidgets`) names Running.

| Key | Where it appears | English |
|---|---|---|
| `title`, `navRail.workStatus` | title bar, tile | Running |
| `navRail.hints.workStatus`, `metadata` | tile hover; page description | Agents at work now, what each is changing on the map, and this computer's load |
| `choose.current` | repository button's label | {repo}. Choose another repository folder |
| `list.label` | the list's name | Agents at work |
| `row.concepts` | row, third line | {concept} and {count, plural, one {# more concept} other {# more concepts}} |
| `row.files` | the same line, no concept | {count, plural, one {# file changed} other {# files changed}} in {folder} |
| `row.shares` | row and work side | Shares its folder with {who} |
| `left.title` | second group | Unmerged, no agent ({count}) |
| `onMap.title` | first part of the work side | On the map |
| `onMap.files` | a concept's line | {count, plural, one {# changed file} other {# changed files}} |
| `onMap.unverified` | a concept's line, opens Review › Unverified | {count, plural, one {# unverified line names a file changed here} other {# unverified lines name a file changed here}} |
| `onMap.rest` | under the concepts | {count, plural, one {# more changed file is cited by no concept} other {# more changed files are cited by no concept}} |
| `onMap.none` | no concept cites them | No concept on the map cites these files |
| `onMap.noMap` | no map | This folder has no map yet. Once it has one, the concepts a session changes show here. |
| `onMap.otherRepository` | map of another repository | The open folder maps another repository, so these files are not compared with it. |
| `onMap.unread` | read failed | Atlas could not compare these files with the map. It tries again when the folder changes. |
| `changes.title` | second part | Changes |
| `changes.nothing` | nothing changed | Nothing changed on this branch yet |
| `changes.onBase` | session on the base branch | This session works on {branch} itself. A commit there does not say who made it, so only files not committed show. |
| `answer` | a waiting session | Open in Needs input |
| `computer.cause.cores` | cause line | {used} of {total} cores in use |
| `computer.usedBy` | the computer's side | Used by |
| `empty.body` | no agent | Start Claude Code or Codex in a folder of {repo}. It shows here with what it changes on the map. |

Kept: `room.waiting*`, `.working`, `.replied`, `.sessionFailed`, `monitor.lastChange`,
`tower.subagents.*`, `computer.*`, `start.none.title`, `withoutAgent*`, `cleanup.*`, `panel.copyPath`,
`reads.*`. Strings only the rooms read are deleted with them.

## Edge cases

- **First run**: no name, state or load for up to ten seconds; rows show tool and number first.
- **Hangul** names and branches cut only between syllables; a concept shows its `display_<locale>`.
- **Folder moved, renamed or unreadable**: today's failure stage; the selection is dropped.
- **Worktree removed while selected**: the row leaves; the next is selected; nothing is announced.
- **Over 500 changed files**: the first 500 names are compared and the line says "of the first 500".
- **A renamed file** counts under its new path. **Offline**: nothing here uses the network but the
  press on Clean up merged.

## Out of scope

- Typing to, answering or stopping a session from Running: Later 2 and 3, or refused (`ed30a160`).
- What the session is doing word by word: it needs the unbuilt live-line switch (`80f8a6cb`).
- A percentage or progress bar: no source knows how much is left.
- Tokens and cost: the rail's usage tile covers Atlas's own conversations.
- Phone widths: the owner's rule; a tablet is the smallest.

## Acceptance criteria

1. **Name.** Given a code folder, the rail reads Needs input, Running, Review, Git, then Agents after
   a gap, uncut at 1040 × 720 in four locales, and no string calls the board Agents. Checked:
   `tests/e2e/app-shell/desktop-shell-rail.spec.ts`, `pnpm ui:look`, a search in the pull request.
2. **One session, one row.** Given one session working in two worktrees (the owner's screenshot as a
   fixture), the list holds one row for it, naming both. Fails with two. Checked:
   `src/shared/lib/work-status/signals/session-board.test.ts`, `tests/e2e/work-status-rooms.spec.ts`.
3. **The map leads.** Given a branch with a committed file a capability cites, the row names that
   capability and Show on the map lands on it; given only uncited files, the row names the folder and
   the side says `onMap.none` once. Fails if a committed file is missed. Checked: Rust tests beside
   `src-tauri/src/work_status/activity/tests.rs`; the same e2e spec.
4. **No borrowed credit.** Given a session on the base branch, or two sessions in one worktree, no
   commit or file is shown as one session's own. Checked: the same unit test.
5. **The computer agrees with itself.** Given cores in use at 90 % or more of the total, the verdict
   never reads Room to spare on the first sample with a cores figure, nor after six samples, the
   cause is `computer.cause.cores`, and no fit is offered. Checked: `computer-verdict.test.ts`.
6. **Nothing new leaves or is written.** Given Running opened, watched and left, no file in the
   repository or outside app data changes, no request leaves, and hidden it reads nothing. The new
   read returns file names only, never contents. Checked: `outbound-inventory.contract.test.ts`, the
   activity tests, `tests/e2e/work-status-load.spec.ts`.
7. **Used width.** Given 1, 3 and 12 sessions at 1040, 1440 and 2400, no text is cut mid-phrase, and
   at 2400 the work side starts beside the list and its parts sit in columns. Checked:
   `pnpm ui:look` captures judged by the designer and planner against `docs/design/screen-judgement.md`.
8. **The owner's moment, with recovery.** In the installed app with three live sessions, the owner
   says within ten seconds which part of the system each is changing; after one ends with unmerged
   work they still find it; and Clean up merged followed by Put back restores what it removed.
   Checked: an installed-app walk recorded in the pull request.

## Risks

1. **Most rows name no concept** (7 of 10 here) and the promise reads empty. In the slice: folders
   take the same place on the row, and `onMap.none` is said once. Probe: over the owner's next seven
   days, the share of sessions with changes that name a concept; under 2 in 10, On the map moves
   below Changes and the vault's cited paths become the work.
2. **It looks like Needs input and is taken for it.** In the slice: Running shows no question and no
   answer button. Probe: which tile the owner opens first when an agent waits.
3. **It is `claude agents` with more pixels.** Probe: the owner still keeps that view open after
   seven days. If so, Later 1 (review) is the reason to come here and starts at once.

## Later

1. **Review this branch**: from a row, Review opens on one unmerged branch, its changes by concept.
   Next, because it serves sessions in any terminal, as all three in the owner's screenshot were.
2. **Start an agent in a worktree** from Running, reusing the workarounds fix's worktree and
   conversation. One-way: what an agent may do unasked. Waits for the owner question.
3. **Open and answer an Atlas conversation** from its row; stop its turn there. Next once 2 ships.
4. **Say how two sessions meet on the map**: both changing one concept, before Git sees a conflict.
5. **Leftover worktrees and Clean up move to Git**: 139 of 156 readers looked for them there. Next
   when Git shows a worktree's unmerged work.
6. The tower's last-hour lane, live line and memory acts (`80f8a6cb`, rounds 2 and 3).

## Order of the first slice

(a) The name and the tile, with the lead's Agents change. (b) The verdict fix (criterion 5). (c) List
and work side with On the map, and the one new read: names of files the branch changed beyond its
base, through the hardened Git runner in the existing activity read. (c) deletes the rooms, the
switch and its stored choice in the same change. (a) and (b) can land before the design is drawn.

## Decision record text

For the lead to file. Title: **The board of running sessions is its own tile, Running, and leads
with the map.**

- **Why**: 2026-12-21, the owner: this board is observation, not agent setup; it needs its own tab,
  name and redesign, and Atlas as an AI development environment is its core. With 156 model readers,
  Running was opened by all to see which sessions still work and to type to one; the owner's word
  for observation by 1 of 12 and 0 of 6.
- **Prior**: overturns `3c3c2560`'s Agents label for `/work-status` and its fold of unmerged
  worktrees; its Needs input label stands. Follows `efb93f30`, ending its one tile for two jobs.
  Amends `80f8a6cb`: rows and the computer row stand; the three spaces become one side beside the
  list, the hour trace leaves row 0, cores in use at 90 % count as busy. Keeps `1607f967`,
  `ed30a160`, `4ec978df`.
- **Decision**: `/work-status` (`g w`) is its own tile and page, Running, between Needs input and
  Review. One row per agent session; the selected session's side leads with the concepts whose cited
  files it changed. The activity read also returns the names of files the branch changed beyond its
  base; no content, nothing written, nothing sent. No act on an outside session.
- **Dissent**: the owner's word was observation. About 3 in 10 changes in this repository touch a
  cited file, so most rows show folders. Readers were models, not people.
- **Falsifier**: in seven days of the owner's use, fewer than 2 in 10 sessions with changes name a
  concept, or they open Agents or Needs input first to see which sessions still work.
- **Owner**: Ontology Atlas owner.

## Owner question

It does not hold up slice 1; it decides Later 2. **When you start an agent from Running, should it
open as an Atlas conversation?** Recommended: yes. It is built for workaround fixes, and it is the
agent work out of the terminal the owner asked for on 2026-12-17. Yes sets aside the five unbuilt
terminal decisions with a new record; no means building those first.

## Revisions

- 2026-12-21: first draft. No repo-inspector policy brief was read; the records above were found with
  `pnpm decisions:find` and read directly.
- 2026-12-21: before the draft was handed over, the owner made the AI development environment its
  core. The problem definition, name and screen were reframed: what exists and does not for acting
  on a session, On the map as the lead, a third naming round with tasks for starting and typing to a
  session, and acts ranked under Later.
- 2026-12-21: after approving the name, the owner asked to manage CPU, memory and ports, then to show
  and manage every agent and every worktree, then to order the tab by what people running agents need.
  Added the provisional skeleton with counts from this Mac; the rest waits for the research.
