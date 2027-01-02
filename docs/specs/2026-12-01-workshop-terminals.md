---
title: "Workshop terminals: your agents in terminals inside Atlas"
doc_type: spec
status: draft
area: agents
date: 2026-12-01
decisions: [d3de3e43-1ee3-4763-a13a-ce0a9a784408, d966966e-e400-43fa-aa21-8d51cbbad18f, 96633169-1af7-4e2f-bbe8-426cff2c2132, 01b5d13d-6532-40b3-8b22-fb14a008c9b5, 634c89c3-b78e-4651-857b-66666c3db356]
---

# Workshop terminals: your agents in terminals inside Atlas

> **2026-12-24:** the first version is now [Start work](2026-12-24-start-work.md), which names the few
> parts of this document that still hold. Do not build from the rest.

**In one minute.** Today you run your coding agents in some other terminal and come back to Atlas
to see which one needs you. This spec makes Workshop the place where they run.

- **What you do.** In Workshop, let Atlas start agents on this computer, once. Workshop's view
  switch then has a first seat, **Terminal**, beside By folder and By session. There, press **Start
  agent** and pick a worktree Git lists for a repository you gave Atlas (or press **Start an agent
  here** beside it, or on its room in By folder). Atlas starts your own Claude Code in a real terminal in
  that worktree, with your shell's settings. The terminal sits in the middle of the screen, and you
  type to it there, exactly as in your own terminal, Korean included.
- **What the list tells you.** Agents sit in four groups, in the order you would act: **Needs you**,
  **Working**, **Resting**, **Ended**. A waiting row says what it waits for and for how long
  ("Waiting for your approval 6m"), and only a waiting name is bold. Every live row ends in one
  figure, its memory. When Atlas cannot tell, the row says so ("No word"). One key, ⌘J, jumps to the
  next agent that needs you, the longest wait first.
- **What the column tells you.** Beside the terminal, a column you can close lists what the agent
  runs (with ports, memory and CPU), which build folders can go to the Trash, and which files it
  changed, with the name of another agent that changed the same file.
- **What it gives up on purpose.** Agents end when Atlas quits. Atlas asks once before its own Quit
  ends them, and after a crash or a rebuild each row says "Ended when Atlas stopped". Keeping agents
  alive across a quit is the next step, not this one.
- **What is kept.** Nothing anyone says in a terminal. On disk there is one line per running agent
  (which worktree, which tool, when it started), so a row can tell you what happened after a crash.
  In memory only: the optional name you gave an agent, and for the last hour the names and times of
  the signals Atlas heard, which draw the line under the terminal and Details' hour strip.
- **Order.** This is slice P0 of the [slice plan](./2026-12-01-atlas-core-slices.md). It answers
  goal 1 of the [problem definition](./2026-12-01-atlas-core-problem.md); how it is built is the
  [architecture](./2026-12-01-atlas-core-architecture.md), sections 3.7 and 7. Decision record 1
  (`d3de3e43`) and the written exception `hosted-agent-terminal` land with it. The screens are
  drawn as pictures first: D1's layout was turned down, direction A was approved on 2026-12-02,
  and later that day the owner accepted one redraw of it, called **the accepted picture** below, to
  build first and improve after (records `96633169`, `01b5d13d`).

Words used below, from the architecture's section 0. **Hosted session**: one agent program in a
terminal Atlas started. **Outside session**: one Atlas did not start (today's Workshop rows).
**Word**: one fixed token an agent tool's hook sends, such as `approval-asked`; the only thing Atlas
reads from a hook. **Status**: what a hosted session tells the person on its row. **Headline**: the
one line a row shows, chosen from a closed list. **Terminal holder**: the part of the app that holds
the terminals. **Switch**: the on-or-off setting that lets Atlas start agents on this computer. **Line
file**: the one small file under app data that lists each live hosted session. **Accepted
picture**: the one drawing of the Terminal seat the owner accepted on 2026-12-02 (state 9 at
1440 × 900 and 1040 × 720, in Korean). **Program**: a process under a hosted session. **Build
folder**: a folder Git ignores whose name is on the closed list under Fixed numbers.

## What only Atlas does

Other tools already run many agents in terminals across worktrees (problem definition, section 1).
A Workshop that only matches them gives a person who already uses one no reason to move. The
problem definition names four things only Atlas does; each slice must carry at least one.

| | What only Atlas does | In this first version |
|---|---|---|
| 1 | **Review in the product's own terms**: from an agent, one press reaches what it changed, with the concepts, decisions and wiki pages it touches | **The first half.** One press, **Open in Changes**, opens the Changes screen for that repository; the pane head names the branch, and the column counts each changed file's lines and names another agent that changed the same file. The map's terms come with the review step after the beta (criterion 19) |
| 2 | **A status that can be trusted**: a closed list of reasons, "cannot tell" said plainly, never "needs you" without evidence | **Carried in full.** The headline table, the bound on "cannot tell", and the next-waiting key. The words arrive in step 2; until then every row honestly says "no word yet" |
| 3 | **Bots with limits that hold** | Not carried. Bots are track B |
| 4 | **Local, with no account, for good** | **Carried in full.** No sign-in, no port; Atlas sends nothing off the Mac, and the agent's own traffic is the agent's; terminal bytes are never stored; the one thing on disk is a line per live session |

*Fails if* a criterion below can be met equally by a terminal tool the person already has; such a
criterion is reshaped before it is built.

## Person and moment

**The person.** Person A of the problem definition: one developer with 20 to 40 agents and 20 to 30
worktrees at once, who no longer codes by hand (problem definition, section 1, citing the owner's
words at `docs/specs/2026-11-21-work-status-destination.md:12, 84-95`). Second: person B, who reads
the map and must read every row without a path, a process id or a protocol word. A person still
learning coding agents was not watched; for them the start dialog's three sentences are the only
teaching this slice does.

**The moment.** The owner, 2026-12-01, in the task that started the core architecture: going back
and forth between an outside terminal and Atlas hurts most. Atlas sees agents; the person acts on
them somewhere else (problem definition, "The moment that hurts most today"). Moments A1 (start),
A2 (which one needs me), A3 (answer it there) and A6 (after a quit or a crash, what happened?) are
this slice's.

**Observed, and not.** Observed: the owner's words above; the order of words in one real agent turn
with a helper, an approval and a question (experiment E18, written out as the paid turn's eighteen
steps in the slice plan, section 12); on the owner's Mac on 2026-12-01, three terminal holders of
different builds of another tool alive at once (problem 1.18). Not observed: anyone using a hosted
terminal in Atlas, because none exists. **The first capture is D1's pictures**, and the first use is
the walk on a beta (R2), which counts how often agents were lost and how often a headline was wrong.
Observed on 2026-12-02: the owner's verdict on D1's list-beside-terminal pictures, that something
about them was off, and the owner's approval of direction A's second drawing (list, terminal,
closable column) after an independent review of three directions; the designer then drew every
state of the States table, ko and en, at 1440 × 900 and 1040 × 720, with an index from each picture
to its state and copy keys. Those pictures were the screens W3 was to match; they are attached to
the pull request, never committed.

Observed later on 2026-12-02, over ten more drawings on direction A: the owner named what was
off (a card and a label on every field read as machine-made; every text one step larger was "not
better"; a two-pane redraw and a redraw with session inks were not what was asked), then accepted
one picture with the words "build it first, improve after", adding that it does not satisfy yet.
That picture draws one state, an approval waiting among ten agents, at 1440 × 900 and 1040 × 720,
in Korean. Not observed in that look: every other state (no agent, forty agents, a failed agent,
the column at 1040, Details, a Trash question) and the English copy on screen; **their first
captures are part of criterion 4**, and the owner's walk of the built seat is the next observation.

## Today

Goal 1's problems, from the problem definition, section 2, with their evidence there:

| # | Problem | Evidence |
|---|---|---|
| 1.1 | Workshop shows sessions and cannot act on them; starting, typing to and answering an agent are written non-goals | `docs/specs/2026-11-21-work-status-destination.md:914-918` |
| 1.2 | Session state is read by running Claude Code under a sandbox on a timer: a waiting agent shows up to 10 s late, and only for Claude Code | `.claude/rules/surface-exceptions.md`, the fifth exception |
| 1.3 | Workshop asks for state on five page timers, 102 calls a minute while nothing happens | `src/views/work-status/model/use-work-status.ts:5-7`; a reviewer's count |
| 1.4 | Nothing Atlas starts survives the app; agent processes it starts are ended at shutdown | `src-tauri/src/acp/session.rs:15` |
| 1.5 | A process that holds a terminal takes its program with it when it dies; the app restarts on every update, crash and development rebuild | experiment E3 |
| 1.6 | Agent tools are not on the path of a program started from Finder | E11: login-only shell, `claude` not found; login and interactive, found |
| 1.7 | One agent can be told, by planted text, to act on another; any channel between sessions is a new way in | a reviewer's probe |
| 1.8 | A person's "no" to an approval produces no event, so a state light can stick | E15 |
| 1.9 | Korean typing in a web terminal is a known source of defects | reported by users of a tool on the same library; unproven for Atlas until the typing probe (P2) |
| 1.10 | "Needs you" has many causes, events arrive from several agents at once, and an approval carries no id | two reviews; E15; E18 |
| 1.11 | In a folder not yet trusted, the tool's trust dialog comes before every hook, with "No, exit" preselected | E2; E17 |
| 1.12 | From a session there is no path to what it changed | Workshop rows link to no change list today |
| 1.13 | Forty agents are forty presses and forty typed prompts | a review |
| 1.14 | Seeing several agents at once is the largest request users of such tools make | reported |
| 1.15 | No key goes to the next agent that needs you; the person scans the list each time | reported |
| 1.16 | Notices fail both ways: too many teach people to turn them off; a missed real wait is the opposite | reported |
| 1.17 | Losing agents is the loss people feel most | reported; the first version's trade |
| 1.18 | A holder that outlives updates can leave older copies running unseen | reported; `ps` on the owner's Mac |

What the code does today, read for this spec:

- Closing the last window reaches the exit request, which stops conversation agents under the
  comment "must not outlive the window" (`src-tauri/src/lib.rs:487-502`); the app handles no close
  request of its own (no `CloseRequested` in `src-tauri/src`). Cmd+Q skips the exit request
  (`src-tauri/src/lib.rs:491-492`).
- The Changes screen keeps its repository as a remembered choice of its own,
  `source-briefing:repository` (`src/views/change-briefing/ui/ChangeBriefingPage.tsx:55`), and
  briefs a repository by period; it has no view of one worktree.
- "Needs you" has been Atlas's wording in a code comment since commit `5823523986` (2026-09-12;
  today `src/features/agent-activity/ui/inbox-rows/HistoryRow.tsx:19`) and in the Work status
  spec's title since `3c4a233df4` (2026-11-22; `docs/specs/2026-11-21-work-status-destination.md:2`),
  both before the study of the architecture's section 15; no screen shows it as a label today. It
  also occurs in a studied project, as do the alternatives weighed ("Waiting for you" 29 / 77,
  "Your turn" 32 / 0, by the count-only check).
  Today's Workshop rows say "Waiting for your approval" and "Waiting for your answer"
  (`messages/en/workStatus.json:108-109`); its Korean count label for waiting sessions is the one
  the new headlines reuse (`messages/ko/workStatus.json:23`).
- The app's window is never narrower than 1040 × 720 (`src-tauri/tauri.conf.json:20-21`), so the
  narrow state is drawn at 1040, not 900.
- Workshop's view switch has two seats, By folder and By session, kept as a remembered choice whose
  only values are `folder` and `session`, `folder` by default
  (`src/shared/lib/preferences/work-status-preferences.ts:60-68`); the switch shows only while the
  building has rooms (`src/views/work-status/ui/WorkStatusPage.tsx:158-160, 220-234`).
- One worktree's newest commits beyond the base branch (at most twenty, with subjects) and its
  uncommitted files (at most sixty, last changed first) are already read on request by Work status,
  two `git` processes one at a time (`src/shared/lib/work-status/tauri-work-status.ts:60-73, 142-145`).
- `docs/DESIGN-SYSTEM.md:314` held "reviving the app-embedded terminal dock" as a Don't with no
  exception; the dock was a plain shell at the bottom of every screen, removed earlier
  (`docs/CHANGELOG.md:1070`). This change re-scopes it to allow Workshop's Terminal seat only.
- Unknown: how the person's own Claude Code version behaves at a word the table only read about
  (the rows marked "read" in architecture 7.6); the walk on a beta settles them.
- Workshop's header joins its parts with a literal middle dot and draws its waiting count in
  `--color-status-warning` at the heavier weight (`src/views/work-status/ui/WorkStatusPage.tsx:44,
  172-211`).
- Work status already reads, every 5 s while it is visible and its load switch is on, the memory
  and CPU of each process under an agent, grouped by a closed list of program kinds, and the Mac's
  memory in use and pressure (`src/views/work-status/model/use-worktree-load.ts:6`;
  `.claude/rules/surface-exceptions.md`, the third exception; the kinds' names at
  `messages/en/workStatus.json:167-177`). It reads no port, and it never reads a command line.
- A fixed list of dependency and build folder names exists for the file-change count
  (`src-tauri/src/work_status/file_pulse/counts.rs:30-44`), whose watcher never opens or stats a
  file. Nothing in Atlas measures a folder or moves one to the Trash; before record `01b5d13d`,
  `pnpm decisions:find trash` matched no record.
- Text has four ink tokens, and text of 11 px and below starts at tertiary
  (`docs/DESIGN-SYSTEM.md:121`); surfaces step canvas, panel, elevated (`docs/DESIGN-SYSTEM.md:120`;
  `app/styles/tokens.css:22-35`). No `--workshop-*` token exists under `app/styles/`.
- The app's Settings is one sheet of nine sections (`src/widgets/app-settings-menu/model/settings-sections.ts:7-17`),
  opened by ⌘, (`src/app/providers/ShellKeyboardSurfaces.tsx:63-67`) through a request that names no
  section (`src/shared/lib/keyboard/surface-requests.ts:8-21`). Its search finds a setting by a
  catalogue entry with a label (`src/widgets/app-settings-menu/model/catalog/settings-catalog-entry.ts:30-37`).
  Its Notifications section holds the announcements of changes in the folder
  (`messages/en/nav.json:122-123`), not anything about a terminal.
- Unknown: what one hosted session leaves in the per-user temporary folder; no run measured it.

## Patterns that already worked

| Pattern | Mechanism, and why it worked | How it fails | What Atlas borrows | What is new here |
|---|---|---|---|---|
| Clinical alarm management (The Joint Commission, Sentinel Event Alert 50, 2013, on alarm fatigue) | alarms are ranked, and only conditions that need a person raise one; fewer, truer alarms are answered | too many non-actionable alarms, and staff silence them all; the alert names this as the cause of missed real alarms | a wait raises one notification, only when a row enters "Needs you", naming the reason; nothing for a finished turn unless asked (step 2) | the reason comes from a closed list folded from the agent tool's own hooks, and "cannot tell" is its own visible state instead of a guess |
| "Next unread" in mail readers (mutt's `next-unread` function, its manual; the `j`/`k` keys of web mail) | one key goes to the next item that needs reading, in a fixed order, so a queue is worked without scanning | an order the person cannot predict, a key that skips items, or a list that re-sorts under the hand | one key goes to the agent with the longest wait; the list shows the same queue as its first group, and no row changes place while the pointer or focus is in the list | the queue is live: a wait that ends while the person is elsewhere leaves it, and the key says so when none waits |
| Terminal apps that ask before quitting with processes running (macOS Terminal's "terminate running processes" prompt; ASSUMED from use, not from a cited document) | the quit is held once, naming what will be lost | asked so often that people click through it; asked when nothing runs | Atlas's own Quit and the last window's close ask once, naming how many agents end, and never when none runs | a second Quit while the question is open quits, so a hung page cannot hold the person in; after a stop nobody could ask about, the rows say so |
| The desktop Trash with Put Back (macOS Finder; ASSUMED from use, not from a cited document) | removing is a move to one known place, and the system remembers where each item came from, so a wrong removal is undone without a backup | an app that deletes for good behind a "clean" button, or a Trash on another disk that cannot hold the item | build folders leave a worktree only through the system's own move to the Trash, after one question, each folder checked again just before | the list of what may go is closed and decided by Git's own ignore verdict plus a fixed list of names, never by a path from the page or an agent |

## Problem and alternatives

**Cause, not symptom.** The friction is not that Workshop lacks a terminal; it is that the person
must leave Atlas to act on what Atlas shows, and comes back to rows that cannot say why an agent
waits (1.1, 1.2, 1.10). A terminal inside Atlas removes the trip; a status from the tool's own
hooks makes the row worth looking at.

**Who loses something.** A person who uses Workshop today keeps every row and spec exactly as
today: the feature is behind a switch, off by default (criterion 12). A person who starts an agent
in Atlas and quits Atlas loses that agent; the dialog, the quit question and the update offer say so
before, and the rows after a crash say so afterwards.

**The Work status spec's non-goals that change** (`docs/specs/2026-11-21-work-status-destination.md:914-924`,
record `d3de3e43`): "starting an agent" is reversed for an existing worktree on the person's press;
"typing to an agent, answering it" is reversed for hosted sessions, where Atlas carries keystrokes
and composes none; "sending a message into a running session" is narrowed to what the person types
into a hosted terminal, with still no way into a session Atlas did not start; "the tool or command an
agent asks approval for" stays hidden.

| Way to give back the ability | Value | Usability | Feasibility | Local-first | Verdict |
|---|---|---|---|---|---|
| **Status quo**: agents in the person's own terminal, Workshop reads their session list every 10 s | rows late and Claude Code only; no way from a row to the agent | two apps, the trip the owner names | works today | holds | loses: it is the problem |
| **Open the person's own terminal app at the worktree** (today's Open button) | no status beyond today's; no way to know which tab | still two apps | works today | holds | loses: the trip stays |
| **Terminals inside Atlas, agents end at quit** (this spec) | the trip goes; rows say why; one press to Changes | one place; loss is loud and bounded | the app process holds the terminals; no new program | holds: nothing stored but one line per live session | **chosen** |
| **A separate keeper so agents survive quit** | adds survival | best | a separate program, a keychain secret, locked frames, two signed betas | holds | later (step 4): it pays only for survival, and survival is built for nobody until the first screen is used |
| **A native terminal view** | saves page memory | system text input | macOS only; nothing of Atlas can cover it | holds | becomes the answer only if the typing probe or the page budgets fail (architecture 18.3) |

**Ranked before chosen.** Across the redraws the owner named four things. By what each gives back
against its cost: (1) *which agent needs me, without reading every row*: felt every few minutes,
and it costs only order, ink and one key, so it is first (the list, W3); (2) *what it changed, and
whether two agents touch one file*: felt at each review, and it costs two Git reads per agent
(F2); (3) *what it is running and what it costs the Mac*: felt when the Mac slows, and it reuses
a reading Atlas already takes, plus ports (F1); (4) *disk the build folders hold*: felt weekly,
and it costs a size walk and Atlas's first act that removes something (F3), so it is last. The
accepted picture shows all four, so all four are specified; the slices land in this order, and
a section whose slice has not landed is not drawn.

| Way to show what an agent runs, changed and left on disk | Value | Usability | Feasibility | Local-first | Verdict |
|---|---|---|---|---|---|
| **Status quo**: By folder shows load per room, Changes shows a repository by period, the person frees disk in Finder or a shell | nothing per agent; no ports; no overlap between agents | three places, one outside Atlas | works today | holds | loses: the trip the owner names, moved from the terminal to the disk |
| **Tabs in the column** (changes, programs, cleanup) | one fact family at a time | a press to see each, and the overlap is hidden behind a tab | same readings | holds | loses: the accepted picture reads all three at one glance, and a hidden collision is the costly one |
| **Three sections in one column** (this spec) | all three per agent beside its terminal | no press; closes with the column | two new reads, one new walk, two acts | holds: every reading stays on the Mac, and the acts are a move to the Trash and a `SIGTERM` | **chosen** |

**Where the three settings live** (the switch, and the two notification settings). Three ways,
decided on 2026-12-02 (record `634c89c3`). *A gear in the list's head with one popover* (this
spec until then): the settings are one press from the agents, but they are set once and would
take room on every visit, and the screen would show two gears, the seat's and the app's. *The
existing Notifications and Agents sections of Settings*: no new section, but Turn off and the
notification settings part ways, and a reference from the seat can open only one place. *One
Terminal section in the app's Settings* (chosen): the place a person already looks, one address
for every reference, and Turn off one step further from a slip; it costs a tenth section and makes
notifications harder to come across, which the walk checks (R2, Later 8).

### What the first version must make true

Criteria 1 to 12, 15 and 16 of goal 1, from the problem definition; each can fail. Criterion 16
arrives with step 2.

1. One press on a worktree starts the person's agent tool in a real terminal there, with their
   shell's login environment. *Fails if* the tool is not found, or a variable planted in the app's
   environment reaches the agent.
2. One click on a row opens that session's terminal at its live screen; what the person types
   reaches the agent as in their own terminal, Korean, Shift+Enter and paste included. *Fails if*
   any line of the typing probe's checklist fails in the real WebView.
3. When an agent stops for the person, the row says so and why, with no timer on the page and no
   clock advanced in the test; never "needs you" when false, except a permission notice that comes
   after its dialog was answered, until the next finished reply. A freshly started agent says it
   waits for the first prompt; an interrupted one does not go on saying "Working". *Fails if* a
   scripted question shows another headline, a fresh one says "Running", one interrupted with
   Escape still says "Working", a question dismissed with Escape still says "Needs you", a question
   of two parts leaves "Needs you" after its first key alone, or the paid turn's trace gives another
   headline than the one written beside a step.
4. When Atlas cannot tell, the row says what it knows, and that never outlasts the next word.
   *Fails if* a headline differs from the script's truth outside the three committed differences,
   or swapping two adjacent words changes the headline outside the committed list of pairs.
5. It holds with 40 hosted sessions at once: each row's headline equals what its script expects at
   every step.
6. A row names its branch, and one press opens Changes for that repository. *Fails if* Changes opens
   on another repository, or the row shows no branch.
7. Ending a session ends every program Atlas can list under it, and no screen claims nothing is
   left. *Fails if* a result value or a message means "none left".
8. The person is told before they lose work and afterwards when nobody could ask: the start dialog,
   the quit question at Quit and at the last window's close, the update offer's count, and the
   "Ended when Atlas stopped" rows; End answers within two seconds of the test's clock. *Fails if*
   any is missing with a live session, the question appears with none alive, a second Quit does not
   quit, a closed window ends an agent without the question, or End is late.
9. Nothing Atlas hands a session lets it drive, read or approve another. *Fails if* a wrong token
   moves any row, or a route, link or request alone starts, types into or ends a session.
10. Atlas keeps no conversation. *Fails if* a planted marker is found outside the terminal's road.
11. Person B can read every row. *Fails if* a headline's message takes a parameter other than a
    count.
12. With the switch off, Workshop and every existing spec behave exactly as today.
15. One key, from anywhere in Workshop, goes to the next session that needs the person, longest wait
    first, and opens its terminal. *Fails if* it lands on a session not on "Needs you", or skips one
    that is.
16. Notifications are off until the person turns them on in the panel; then one system notification
    is raised when a session starts needing the person, once per wait, naming the reason, and none
    for a finished turn, a helper or a request the tool approved by itself unless finished turns,
    a second setting, are on too. *Fails if*, on the stand-in agent's scripts, a notification is
    raised with the setting off, a word that leaves the headline outside "Needs you" raises one, one
    wait raises two, or a body holds vault text or agent output.

In criteria 15 and 16 this spec reads "needs the person" as: a "Needs you" headline, or an agent
that stopped with an error and was not opened since (state 51). The count, the key and the
notification use that one reading, so the header never counts an agent the key cannot reach. In
criterion 16, "in the panel" is read as the Terminal section of the app's Settings (record
`634c89c3`).

### The first version, and what it gives up on purpose

From the architecture, 7.1:

| The first version does | It does not, yet |
|---|---|
| start the person's agent tool in a real terminal, in an existing worktree, on a press | create a worktree |
| show the live terminal and carry what the person types | pass a first prompt, or compose any input |
| say on each row whether the agent needs the person and why | let the person answer from the row; the terminal is where they answer |
| name the branch in the pane head, count each changed file's lines in the column, and open Changes for that repository in one press | open Changes on one worktree; show a diff's text inside Workshop; merge or remove a worktree |
| list what an agent runs by kind, with ports, memory and CPU, and stop one program on a press | name a program beyond a closed list of kinds; read a command line |
| move a worktree's build folders to the Trash on a press | delete anything; move a dependency folder, a file or anything Git tracks |
| end a session and every program Atlas can list under it, with `SIGTERM` | force-end with `SIGKILL` |
| ask once before Atlas's own Quit ends agents | survive Atlas quitting: agents end when Atlas quits, updates, is rebuilt or crashes |
| go to the next session that needs the person with one key, the longest wait first | answer from a notification |
| show one terminal at a time | show two to four side by side: slice W4, right after W3 |
| run on macOS | run on Windows or Linux: one honest line there |

### Fixed numbers, and what one press opens

- **Sessions: at most 40**, the owner's own number. The 41st start is refused and says so
  (`error.limit`).
- **History: 1,000 lines** a terminal, in Rust and in the page alike, so opening a terminal again
  shows all of it.
- **Memory: at most 10 MiB a session's terminal**, counted the way an allocator counts, and at most
  410 MiB for forty. When a session reaches its ceiling the oldest history is cut first and the
  column's Details says how many lines were kept (`detail.linesDropped`); if the screen alone is
  over, it is cleared and Details says so (`detail.screenCleared`).
- **Which program.** Atlas looks up `claude` with the same lookup the Agents screen uses, on the
  `PATH` the person's shell sets (the captured environment), so a tool found only on that `PATH` is
  found, and of two candidates the first on that `PATH` wins, as in the person's own terminal. The
  shell runs once for the app's run, and again on **Read settings again**.
- **End waits at most two seconds** for the programs it signalled, then answers with both counts.
- **Open in Changes** writes the row's repository into the Changes screen's remembered repository
  (`source-briefing:repository`) through one small shared function and opens Changes. Changes then
  briefs that repository by period, as it does today; it does not open on the worktree. The pane
  head names the branch so the person knows what to look for.
- **Names: at most 20 characters.** The start dialog has one optional field, `start.name`. A name
  stands for the branch in the list and the pane head's title; without one the branch stands there,
  in mono. The name lives in the terminal holder's memory with its session and goes with the row:
  it is in no file, log or signal, it is never an argument or a variable of the agent, and a row
  that comes back after a crash shows its branch.
- **Layout (the accepted picture, 2026-12-02; direction A's three regions stay).**
  - *A seat, not a hidden board.* With the switch on, Workshop's view switch gains a first seat,
    **Terminal** (`seat.terminal`), before By folder and By session; the remembered choice gains the
    value `terminal`. With the switch off the seat is absent, a remembered `terminal` reads as
    `folder`, and Workshop opens on By folder exactly as today. There is no "hide terminal" press:
    the board is one press away in By folder, and leaving the seat leaves every agent running.
  - *Three regions, two tones.* Left, the agent list, 312 px. Centre, the real terminal of the open
    agent under a pane head and over a foot. Right, the closable column `side.title`, 333 px. The
    list, the column, the three heads (44 px) and the three feet (32 px) share one surface, and the
    terminal is the one block a step lighter, so the heads read as one line and the feet as one
    line, their text on one baseline. Regions are told apart by that step alone: no line between
    regions or rows, none above a foot, none under Workshop's header on this seat. No card, glow,
    gradient, left stripe or coloured border anywhere on the seat.
  - *The list.* Head: `hostedList.count` and **Start agent** (`hostedList.start`), nothing else:
    no gear, no search and no order word (the settings are under **Settings** below). Then four
    groups in this order, an empty one
    not drawn: `group.waiting` (the longest wait first, which is ⌘J's order; an agent that stopped
    with an error and was not opened since sits on top), `group.working`, `group.resting` (replied,
    ready, no word, key pressed, running) and `group.ended` (the newest end first); start order
    inside Working and Resting. While room is left, a fifth, `group.free`: the worktrees Git lists
    that have no agent, newest commit first, each a press that opens the start dialog. A group
    label is 28 px high at label size and the heavier weight, in the second ink with its count in
    the third, its left edge on the dots' left edge (14 px); groups are 20 px apart.
  - *A row.* 32 px: a dot, the name, at most one quiet note beside it, and one trailing figure.
    Notes, in the third ink at label size: the first listening port (`:5173`); `headlineShort.noWordYet`
    for no word and for a key pressed; an ended row's age (`clock.hoursBack`), `headline.failed` or
    `headlineShort.lost`. The figure is the memory Work status's load reading credits to that
    session, in GB with one decimal, tabular, in the third ink, and every figure in the list ends
    on one right edge; an ended row has none. A waiting row is 52 px: under its name, its headline
    and the wait's age in the second ink (`headline.approval` `clock.waitMinutes`). The open row
    carries the selection wash; its branch is in the pane head and is not repeated in the row. A
    row's title on hover or focus is its branch, its repository, every port and its full headline.
  - *Rank by ink.* Three text inks and no fourth. First: the three pane titles, a waiting name
    and the open row's name. Second: other live names, labels, the column's numbers, a waiting
    row's second line, the pane head's state words and the heard items. Third: an ended name,
    counts, notes, units, the list's memory, sub-labels and feet. The heavier weight is on pane
    titles, labels and a waiting name, nowhere else. Three sizes: pane titles, rows, and labels with
    notes and feet. Mono only on branches, ports, folders and file names.
  - *Colour.* The warning colour is on a waiting dot, in the list and in the pane head, and on the
    header's waiting count; on nothing else. The danger colour is on the dot of an agent that
    stopped with an error and was not opened since, and, dimmer, on the words `headline.failed` of
    an opened one in Ended; on nothing else. Dots: waiting, filled warning; working, filled in the
    second ink, the only mark that moves (one slow breath; still under reduced motion); resting, a
    ring in the third ink; ended, none. Work status's session inks are not used on this seat.
  - *Movement.* (1) No row changes place while the pointer or keyboard focus is in the list;
    pending moves happen together once both have left. (2) A row changes group only after its new
    state has held 5 seconds, except a row entering Needs you, which moves at once; its dot and
    words change at once in every case. (3) The open row keeps its place until another is opened.
    (4) A move is one slide of `--motion-fast`, instant under reduced motion. (5) Order is
    recomputed only when a session's signal arrives. Rule 2 needs one one-shot 5-second timeout,
    alive only while a move is pending on the visible seat.
  - *When the list is long*, in this order: the free worktrees leave; Ended folds to one 28 px
    line above the foot, `hostedList.below` with `group.ended`, which opens it on a press; rows of
    two lines turn one line, resting, then working, then waiting (in this design only waiting rows
    have two: the note becomes `headlineShort.*` and the age), the open row last; then the list
    scrolls under the Needs you group, which stays pinned while it takes at most half the list's
    height, and `hostedList.below` names the groups out of view with their counts, joined by commas.
    Judged on a change of row count or window size only, never while the pointer is in the list.
  - *The pane.* Head: the dot, the name as the pane's title, the branch in mono in the third ink,
    the headline with its age in the second ink (a working agent adds `helpers.count` in the
    third), then at the right `pane.commits` and `pane.uncommitted` in the third ink (only while
    the column is closed and there is room), `changes.open`, and the toggle `pane.columnOpen` /
    `pane.columnClose`. Foot: `heard.label`, the two newest things Atlas heard with clock times
    (`heard.*`, consecutive repeats merged as "×N"), and at the right ⌘Esc with `pane.backToRows`
    as plain text, not a key chip.
  - *The list's foot.* `foot.macMemory` at the left and `foot.agents` at the right, in the third
    ink; the agents' CPU total is the foot's tooltip (`foot.agentsCpu`). `foot.memoryTight` or
    `foot.memoryLow` follows the Mac figure only while macOS reports memory pressure above normal,
    in the same ink. With Work status's load switch off the foot says `foot.loadOff` and no row
    has a figure.
  - *On hover or focus only.* Two things: the ⌘J chip on the Needs you label (`next.label`), and
    the stop icon on a program's row in the column (`side.stop`). Both also show on keyboard focus,
    in a slot kept for them so nothing shifts. Nothing else appears on hover, and no state is told
    by hover alone.
  - *Nothing over the terminal.* No Atlas colour, mark, box or element is drawn over terminal
    content or positioned from it; an agent's own dialog is terminal output on the cell grid, in the
    terminal's palette. A terminal with fewer rows of output than its height draws from the top.
  - *Widths.* The terminal is never narrower than 636 px (80 columns). The list and the column are
    both open beside it from a 1,344 px window; from 1,284 to 1,343 px the list narrows to 252 px
    while the column is open; under 1,284 px opening the column hides the list and the column says
    so first (`side.hidList`), and closing it brings the list back. With the column closed the list
    is 312 px at every width. At 1440 × 900 the column starts closed only when the person closed
    it; at 1040 × 720 it starts closed.
  - *Fitting.* Five rules decide what gives way when room runs short: the pane head drops
    `pane.commits` and `pane.uncommitted`, then the branch, and never the name or the headline; the
    heard foot drops its older item whole before it cuts one; the column's sections scroll between
    its fixed head and foot, each section showing at most eight value rows (What changed: twenty)
    and then `side.more`; the list folds in the order above; a terminal with fewer rows than its
    height draws from the top.
  - *Where the keys go.* Terminal focused: the pane head's lower edge is drawn, in
    `--color-indigo-accent-a32`, the one line on the seat, and the terminal's cursor is solid. List
    focused: the row carries the focus ring, the edge is not drawn and the cursor is hollow. The
    change takes `--motion-fast`, instant under reduced motion.
  - *Workshop's header on this seat.* Its parts are set 14 px apart with no middle dot between them
    and no line under it; the waiting count keeps today's warning colour and counts hosted rows on
    "Needs you" and unopened failures, the same number in every view. By folder and By session
    keep today's header, and neither has a ⌘J chip. The board's rooms keep **Start an agent here**
    through a slot `src/widgets/work-tracks/` offers and the Workshop page fills.
- **Tokens.** Every value of the accepted picture maps to an existing token; the picture's own hex
  values are not used. Measured contrast is on `--color-panel`, with the picture's in brackets.

  | In the picture | Token | Contrast |
  |---|---|---|
  | list, column, heads and feet | `--color-panel` | 1.05:1 over the header's canvas (1.08) |
  | the terminal block | `--color-elevated` | 1.09:1 over panel (1.08) |
  | the open row, a hovered row | `--color-overlay-2` over panel | |
  | first ink | `--color-text-primary` | 16.7:1 (12.9) |
  | second ink, and terminal text | `--color-text-secondary` | 12.1:1 (9.4) |
  | third ink | `--color-text-tertiary` | 7.3:1 (5.4, under the 7:1 floor for 11 px text) |
  | waiting dot and header count | `--color-status-warning` | 10.4:1 (7.8) |
  | failed dot; failed words | `--color-status-danger`; `--color-danger-text` | 4.8:1; 6.5:1 |
  | the focus edge | `--color-indigo-accent-a32` | |
  | sizes and weight | `--text-body-lg`, `--text-body`, `--text-label` with their leadings; `--font-weight-emphasis` | |
  | the open row's and a button's corner | `--radius-chip` | |
  | row heights and gaps (32, 52, 28, 44, 20) | the 4 px spacing scale | |

  Two things have no existing token and are **proposed**, to be added by the slice that draws them
  with an entry in `docs/DESIGN-SYSTEM.md` and their values in a new `app/styles/workshop-tokens.css`
  beside `work-status-tokens.css` (`src/shared/lib/cn.ts` changes only if a type step is added,
  and none is): for W2, the terminal's sixteen colours `--workshop-term-ansi-0` to `-15`
  (`#2f2f2c`, `#d48a86`, `#6aa98a`, `#bdb173`, `#7f9bd1`, `#b393c6`, `#69aeb4`, `#bcbab3`,
  `#8e8c86`, `#e5a6a2`, `#8cc4a6`, `#d2c88c`, `#a3b6de`, `#c9afd8`, `#8fc8cc`, `#dbd9d2`; normal
  colours 6.0 to 7.8:1 and bright ones 8.3 to 9.95:1 on the terminal block as drawn, to be measured
  again on `--color-elevated`) and `--workshop-term-selection` (`#343c50`); for W3, the working
  dot's breath, `--workshop-dot-breath-duration` (2,400 ms) and `--workshop-dot-breath-low` (0.55
  opacity). The existing run pulse swells and has a halo, which this seat rules out. If the first
  ink reads as harsh in the build, the way back is a `--workshop-ink-*` trio at the picture's
  values, which first needs the 7:1 floor of `docs/DESIGN-SYSTEM.md:121` decided for this seat.
- **Ages, and the one tick.** A waiting row and the pane head show a wait's age
  (`clock.waitMinutes`, from 60 minutes `clock.waitHours`); an ended row, a failed row and a
  replied pane head show an age back (`clock.minutesBack`, `clock.hoursBack`, `clock.yesterday`,
  and Work status's existing `monitor.justNow`), from two times each session's sheet row carries:
  when its wait began and when its last word arrived. One shared 60-second tick, alive only while
  the Terminal seat is on screen and the window visible, redraws those texts; it calls nothing,
  raises nothing, and no headline, row order or ⌘J target reads it, so criterion 3's "no timer"
  holds for every headline. The seat's timers are therefore three and no more: that tick; the
  one-shot of movement rule 2; and Work status's existing 5-second load read while its switch is
  on, which the seat shares and does not copy. Outside the Terminal seat the page holds no timer
  of this feature.
- **What Atlas heard, in memory only.** For each live session the terminal holder keeps a list of
  what it folded: the time and fixed name of each word, key event and process exit, with the
  headline after it. **At most 256 entries a session, none older than 61 minutes** (the oldest
  leaves first), and the headline in force before the oldest entry, so the last hour can be drawn;
  about 6 KiB a session and 240 KiB for forty. It is never on disk, in a signal, in the fact
  sheet, in a log or in copied text beyond what the column shows, and it holds no conversation
  content: only names from the word table's closed list. It goes when the session's row is
  dismissed or Atlas quits. The page reads it for the open session only, when that session is
  opened or its own signal arrives. It draws the heard foot (`heard.*`) and, in Details, the hour
  strip (`side.hour`, `side.now`; minutes per state described by `side.hourSentence` from
  `hour.*`, no legend).
- **The column, top to bottom.** `side.hidList` when it hid the list; then three sections 28 px
  apart, an empty one not drawn; then its foot. A section is a label row and value rows, each
  28 px; a number is in the second ink with its unit in the third; every figure ends on one of two
  right edges (a 56 px cell, then a 30 px cell).
  1. `side.running`, with `side.columns` over the two edges. First `side.self`, the agent tool's
     own processes; then one row per program that listens on a port, named by its kind (Work
     status's `load.tool.*`) with its ports in mono; then one row per remaining kind with its
     count. Memory is in MB under 1,000 and in GB with one decimal from 1,000; CPU is a whole
     percent of the whole Mac. Largest memory first. A row that is exactly one program, other than
     `side.self`, shows the stop icon on hover or focus. With the load switch off the section says
     `side.loadOff`. After End it starts with `end.result` and `end.detached`, always, and lists the
     listed programs still running.
  2. `side.cleanup`, its total once, in the label row. One row per build folder of this worktree
     (path in mono, size on the first edge), largest first, then **Move to Trash** (`side.trash`)
     on the rows' text edge. While sizes are counted the total reads `side.measuring` and the press
     waits; a count that reached its ceiling reads `side.sizeAtLeast`. Not drawn with no build
     folder; `side.cleanupUnread` when the reading failed.
  3. `side.changed`, with the lines added and removed in the label row, both in the second ink.
     Under `side.uncommitted` and then `side.committed` (sub-labels at label size in the third ink,
     4 px above their rows), one row per file: its name in mono, lines added on the first edge and
     removed on the second, a zero an empty cell, and `side.newFile` as the note of a file Git
     does not track yet. A file another hosted agent's worktree also changed is the one two-line
     row (52 px): its second line is `side.overlap` with that agent's name (`side.overlapMany` for
     more than one), in the second ink, and pressing it opens that agent. It states that two
     worktrees changed one path, never that they conflict. `side.nothingChanged` with no change;
     `side.changesUnread` when Git could not be read.
  The foot is `pane.openRowDetail`. Pressing it shows **Details** in place of the three sections,
  and pressing it again, or Escape, brings them back: the full sentence (for a "Needs you" reason
  its `notify.<reason>` body, `lead.several` for two or more; `detail.helpers` while helpers work;
  otherwise the `lead.*` sentence of the headline) with `side.heardWhen`; the hour strip and its
  sentence; the folder and `side.beganAt`; the six `rowDetailLabel.*` fields, `start.folder` with
  the exact folder, `detail.environment*`, `detail.linesDropped` or `detail.screenCleared`;
  `detail.copy` at the left, and at the right **End** for a live agent, or **Dismiss** and, with
  two or more ended rows, **Dismiss all** (`hostedList.clearEnded`). Details is shown by itself
  while the open agent has ended, failed or was lost.
- **Readings behind the column, and their ceilings.** All are for hosted sessions only and run only
  while the Terminal seat is visible; none has a timer of its own.
  - *Programs and ports.* Memory and CPU come from Work status's existing load reading. Ports are
    new: with that same sample, the port numbers on which a hosted session's programs listen for
    TCP; never an address, a peer or anything else of the socket. A row draws at most its first
    port in the list and three in the column; the rest are in its title.
  - *Changes.* Two Git runs for the open agent's worktree (lines per file between the merge base
    and HEAD, and between HEAD and the working tree), when the column opens, another agent is
    opened, or that session's headline changes. For overlap, each other hosted worktree's changed
    paths are read the same way, one worktree at a time, only when its headline changed since its
    last reading, and kept as one-way hashes. At most one Git process at a time for all of this,
    at most 2,000 paths a worktree (beyond that, no overlap is claimed for it), and 40 silent
    sessions for a minute cause 0 reads. Only names and counts are read, never a file's text.
  - *Build folders.* For the open agent's worktree, when the column opens, another agent is
    opened, or a move to the Trash ends: one Git listing of ignored folders, then one walk that
    reads sizes and opens nothing, on one background thread for the whole app, stopped when
    another agent is opened, with a ceiling of 300,000 entries. A build folder is a real folder
    (never a symlink or a file) inside the worktree that Git ignores and whose name is `target`,
    `build`, `dist`, `out`, `.next`, `.turbo`, `.gradle`, `DerivedData`, `__pycache__`, `coverage`,
    `tmp` or `.cache`, or is `.vite` or `.cache` directly inside a `node_modules`. Never offered:
    `node_modules` itself, `Pods`, `.venv`, `.git`, anything Git tracks, anything outside the
    worktree.
  - *The two acts.* **Move to Trash** asks once (`trash.question`); on yes, Atlas checks each
    folder again (still that real folder, still ignored, still on the list) and hands the ones that
    pass to the system's own move to the Trash, so Finder's Put Back returns them; it never
    deletes, and a folder that fails its check stays. **Stop** asks once (`stop.question`); on yes,
    Atlas sends `SIGTERM` to that one program after End's identity checks (same start time, owner
    and parent, never Atlas, its ancestors or another user's process), waits at most two seconds,
    and says so if it is still running. The page names a folder or a program only by an id from the
    reading it was given, never by a path or a process number of its own.
- **Settings: one section of the app's Settings, "Terminal".** The seat has no gear; the only gear
  on the screen is the app's own. The section (`nav.settingsMenu.section.terminal`, with its
  purpose line) is listed in the macOS app only, in the "This computer" group after Agents, and ⌘,
  reaches it as it reaches every section. It holds, top to bottom: the switch, labelled
  `switch.label`, saying `switch.on` with **Turn off** and `switch.offNote`, or `switch.off` with
  **Turn on**, which asks the same question as in Workshop (state 2) and leaves Settings open; and,
  from step 2, while the switch is on or a hosted session lives, `notify.needsYouSetting` and what
  follows it (states 38 to 40). Turn off acts at once, without a question: it ends nothing and
  Turn on undoes it. Settings search finds all three by their labels. Two places on the seat point
  there, neither a new control in the list's head: the empty seat's text press `seat.settings`,
  which opens Settings on this section, and the turn-on question's sentence `switch.whereOff`,
  plain text because a press that leaves a question is a trap.
- **End asks once.** `end.question` with `end.stops` and `end.keeps`; **Keep running**
  (`end.keep`) is the default and takes Return and Escape, **End** is the danger button.
- **Keys.** The next-waiting key is **⌘J**, and **⌘Esc** leaves a terminal; both work inside a
  terminal, because a terminal takes Tab and Escape for itself and never receives a ⌘ key. ⌘J has
  its own listener ahead of the page's other key handlers and acts on ⌘ alone, since Ctrl+J is an
  agent's newline. D1 checked both against `src/` and found no collision; T4b checks the app menu
  again, and a collision changes the key in this spec's Revisions, nothing else.

## Flow

1. When the person opens Workshop with the switch off, Atlas shows today's Workshop unchanged, on
   By folder with today's two seats, and, above the board, one line, `switch.off`, with **Turn on**.
2. When the person presses Turn on, Atlas shows `switch.confirmQuestion` with the three sentences
   `consent.files`, `consent.endsOnQuit` and `consent.talkNotRead` (and `consent.rebuildEnds` in a
   development build), then `switch.whereOff`, and **Turn on** / **Cancel**. Turn on writes the one switch value, the view
   switch gains the **Terminal** seat (`seat.terminal`) first, and Workshop shows it. From then on
   `switch.on`, **Turn off** and `switch.offNote` live in the Terminal section of the app's
   Settings (flow 19).
3. When the person opens the Terminal seat with no session, the centre lists the worktrees Git
   lists that have no hosted agent, per repository (`startPicker.title`), each with
   `startPicker.newestCommit` (or `startPicker.mainFolder`) and **Start an agent here**
   (`start.button`), with the text press `seat.settings` under them, and the list says
   `panel.empty`. When the person presses **Start agent** in the
   list head, Atlas opens the same worktrees as one popover under it, the first row focused, with
   `startPicker.hint` and **Close**; arrows move, Escape closes, and with no such worktree it says
   `startPicker.none`. When the person presses a row there, or Enter, or a row of `group.free`, or
   **Start an agent here** in the centre or on a room in By folder, Atlas shows the start dialog:
   the title `start.title` with the tool and branch, the worktree's folder under `start.folder`,
   the optional field `start.name` with `start.nameHint`, the same three (or four) sentences,
   `start.environment` with **Read settings again**, and **Start** / **Cancel**.
4. When the person presses Start, Atlas starts their Claude Code in a terminal in that worktree,
   switches to the Terminal seat, adds a row to Resting with the name (or the branch) and the note
   `headlineShort.noWordYet`, opens it and puts the focus in its terminal. Nothing is typed into
   it, and the name goes nowhere but the list and the pane head; if the tool asks whether to trust
   the folder, the person answers in the terminal (step 1 of the slices: every row says this until
   step 2 brings words).
5. When the agent's hooks send words (step 2), Atlas folds them and the row follows the table of
   architecture 3.7: its group, its dot and, in the pane head, its headline (`headline.readyFirst`
   at start, `headline.working`, a `headline.<reason>` when it stops for the person,
   `headline.replied` after a reply). The row changes group by the movement rules. Each word goes
   into the session's heard list in memory, and the heard foot under its terminal shows the two
   newest.
6. When an agent stops for the person, Atlas announces it once to assistive technology, its dot
   turns to the warning colour, its row joins Needs you at once (unless the pointer or focus is in
   the list, then when both leave) with its name bold and its reason and wait under it, and the
   group's and the header's counts rise. When an agent stops with an error, its row goes to the top
   of Needs you with a danger dot, a bold name and `headline.failed` with its age, and is counted
   there until the person opens it; then it joins Ended. From step 2 Settings' Terminal section shows
   `notify.needsYouSetting`, off, with `notify.macWillAsk` under it until macOS has been asked.
   When the person turns it on, Atlas asks macOS once; if macOS refuses, the setting goes back off
   and the section shows `notify.macRefused` with `notify.openNotificationSettings`. With it on,
   Atlas raises one system notification per wait (`notify.title` and `notify.<reason>`; for an
   error `notify.titleFailed` and `notify.failed`), and only then offers the second setting
   `notify.finishedTurns`, off, which adds `notify.replied`. A body holds the branch and a fixed
   sentence, never a given name, vault text, a commit subject or agent output. Clicking a
   notification brings Atlas forward on the Terminal seat with that session open; it sends nothing
   to the agent. Both settings are kept beside the switch in `<app data>/settings.json`.
7. When the person presses ⌘J anywhere in Workshop, or the ⌘J chip on the Needs you label, Atlas
   moves to the Terminal seat, opens the first row of Needs you and puts the focus in its terminal;
   pressed again, the next. A key typed in a terminal moves no row by itself: when the agent's next
   word ends the wait, the row leaves the group by the movement rules and the counts fall. When
   none waits, Atlas says `next.none` in the app's toast and to assistive technology, and nothing
   opens.
8. When the person presses a row, Atlas shows that session's terminal at its live screen and keeps
   the focus in the list; Enter moves it into the terminal. When the person types in the terminal,
   Atlas carries the keys to the agent in order; ⌘Esc moves focus back to the list. When the person
   presses a link in the terminal's output, Atlas opens it in the browser only if it is an `http` or
   `https` address; any other link, such as `file:` or `javascript:`, opens nothing.
9. **When the evidence is missing or the agent is wrong**: if the person presses Escape while the
   agent works, or answers a dialog Atlas cannot match, the row goes to Resting with the note
   `headlineShort.keyUnheard`, the pane head says `headline.keyUnheard` and Details
   `lead.keyUnheard`, until the next word; if no word ever arrives (an untrusted folder, hooks
   off), the row keeps the note `headlineShort.noWordYet` and Details says `lead.noWordYet` and why
   that may be (`detail.noWordYet`); if Atlas could not make the folder for notices, Details says
   `detail.hearsNothing`. If Git cannot be read for the worktree, What changed says
   `side.changesUnread` and Clean up `side.cleanupUnread`; a size count that reached its ceiling
   says `side.sizeAtLeast`, never a smaller figure as the whole; a worktree with more changed paths
   than the ceiling gets no overlap line, and no line ever says that nothing overlaps; with the
   load switch off the rows have no figure and Running says `side.loadOff`. Atlas never answers
   for the agent.
10. When the person presses **Open in Changes** in the pane head, Atlas opens Changes for that
    repository.
11. When the person presses the column toggle, Atlas opens or closes the column `side.title`; at a
    window under 1,284 px opening it hides the list with `side.hidList`. The choice is kept for the
    app's run. When the person presses `pane.openRowDetail` in the column's foot, the column shows
    Details in place of its sections; again, or Escape, and the sections are back.
12. When the person presses **End** in Details, Atlas asks `end.question` with `end.stops` and
    `end.keeps`, **Keep running** focused. On End, Atlas ends the session by the end rule; the row
    joins Ended by the movement rules, the pane head says `headline.ended`, and the column's
    Running section says `end.result` and, always, `end.detached`. **Dismiss** in Details removes
    that ended row, **Dismiss all** every ended row; neither touches a folder or a file.
13. When the person quits Atlas (menu, ⌘Q, tray) or closes the last window with an agent alive,
    Atlas shows `quit.question` with **Stay**, the default that Return takes, and **Quit**, the
    danger button; Quit ends every session and quits, Stay keeps everything, and a second Quit while the question is open quits.
14. When Atlas starts after a crash, a forced quit or a development rebuild, each session that was
    alive shows a row in Ended with its branch and the note `headlineShort.lost`; opened, the pane
    says `lead.lost` and `detail.lost` with **Start an agent here** and **Dismiss**.
15. When an update is offered with agents alive, the offer's body is `update.agentsThatEnd` in place
    of its usual text (the offer is a fixed card of at most two body lines); installing
    ends them by the rule first.
16. When the person presses **Move to Trash** in Clean up, Atlas asks `trash.question` with
    `trash.what` and `trash.restore`; **Keep** is the default and takes Return and Escape. On
    **Move to Trash**, Atlas checks each listed folder again and moves the ones that pass to the
    macOS Trash; then it reads the section again and says `trash.done`, or `trash.partial` when a
    folder had changed or would not move, or `trash.failed` when none moved. Nothing is deleted.
17. When the person presses the stop icon on a program's row, Atlas asks `stop.question` with
    `stop.what`; **Keep running** is the default and takes Return and Escape. On **Stop**, Atlas
    sends that one program `SIGTERM` after its identity check; the row leaves when the program
    ends; if it still runs two seconds later Atlas says `stop.stillRunning`, and if it was no
    longer the program listed, `stop.gone`, and nothing was signalled.
18. When the person presses the second line of a file that another agent also changed, Atlas opens
    that agent: its row is the open row and its terminal is in the centre.
19. When the person presses `seat.settings` on the empty seat, or presses ⌘, and chooses Terminal,
    Atlas shows the app's Settings on its Terminal section. When the person presses **Turn off**
    there, Atlas writes the switch off at once: new starts are refused (`error.terminalsOff`),
    running agents keep running (state 50), and the section says `switch.off` with **Turn on**.

## States

The website opens no folder and runs no agent (`.claude/rules/surfaces.md`), so every web cell is
the same: **Out of scope: the website shows the app-only page; it reads no session and has no
switch.** Each macOS cell is in dark mode, ko and en, at 1440 × 900 and at the app's smallest
window, 1040 × 720, built only from existing primitives and tokens (and the proposed ones under
Tokens). The accepted picture draws state 9 with ten agents at both sizes, in Korean; every other
state is built from this table in that picture's look, and direction A's earlier pictures stay a
reference only where this table says nothing else. W3 and W3b capture each state not drawn
(criterion 4). The pictures are attached to this spec's pull request, never committed. "The
column" is `side.title`; "the heard foot" is the line under the terminal; "Details" is what
`pane.openRowDetail` shows in the column; "the Terminal section" is that section of the app's
Settings (Fixed numbers, Settings), which the website, Windows and Linux do not list; "a note" is
the quiet text beside a row's name.

| # | State | Web | macOS app: what the person sees, and can do next |
|---|---|---|---|
| 1 | The switch off | Out of scope (above) | today's Workshop on By folder, with its two seats only, one line `switch.off` and **Turn on** above the board |
| 2 | The switch's confirm | Out of scope | a dialog: `switch.confirmQuestion`, the three `consent.*` sentences, `switch.whereOff`, **Turn on** / `switch.cancel`; the same dialog from **Turn on** in the Terminal section |
| 3 | On, no session | Out of scope | the Terminal seat: the centre lists the worktrees without a hosted agent under `startPicker.title`, each with `startPicker.newestCommit` (`clock.minutesBack`, `clock.hoursBack`, `clock.yesterday`) or `startPicker.mainFolder` and **Start an agent here**; under them the text press `seat.settings` in the third ink, which opens the Terminal section; the list says `panel.empty` under its head (`hostedList.count` with 0 and **Start agent**); the list's foot shows `foot.macMemory` alone |
| 4 | Start dialog, release build | Out of scope | `start.title`, `start.folder` and the folder, the empty field `start.name` with `start.nameHint` (it takes 20 characters and keeps what was typed when the dialog shows an error), `consent.files`, `consent.endsOnQuit`, `consent.talkNotRead`, `start.environment` with **Read settings again**; **Start** / **Cancel** |
| 5 | Start dialog, development build | Out of scope | as 4, plus `consent.rebuildEnds` |
| 6 | A session starting | Out of scope | **Start** shows `start.starting` and is not pressable twice; the row appears in `group.resting` with its name, or its branch in mono, and the note `headlineShort.noWordYet`; it is the open row, its terminal in the centre with the focus |
| 7 | No word yet | Out of scope | a Resting row: ring dot, name, the note `headlineShort.noWordYet`, memory; the pane head says `headline.noWordYet`; Details says `lead.noWordYet` and `detail.noWordYet`; What changed says `side.nothingChanged`; the heard foot says `heard.none` |
| 8 | Ready for the first prompt | Out of scope | a Resting row with no note; the pane head says `headline.readyFirst`; Details says `lead.readyFirst`; the heard foot `heard.started`; press the row, Enter, type |
| 9 to 15 | Needs you, one reason each | Out of scope | a 52 px row in `group.waiting`: warning dot, the name in the first ink at the heavier weight, memory, and under the name `headline.approval`, `.question`, `.planDecision`, `.toolForm`, `.replyFailed`, `.limitEnded` or `.signIn` with `clock.waitMinutes` (`clock.waitHours` from an hour) in the second ink; the pane head says the same words in the second ink beside a warning dot; the group's and the header's counts include it; Details says its `notify.<reason>` sentence and `side.heardWhen`; the heard foot names it (`heard.approval`, `heard.question`, `heard.planDecision`, `heard.toolForm`, `heard.replyFailed`, `heard.limitEnded`, `heard.signIn`); ⌘J reaches it. State 9 among ten agents is the accepted picture |
| 16 | Needs you, two reasons at once | Out of scope | `headline.several` with the count as the row's second line and in the pane head; Details says `lead.several`, then one `notify.<reason>` sentence per reason |
| 17 | A key was pressed | Out of scope | a Resting row with the note `headlineShort.keyUnheard`; the pane head says `headline.keyUnheard`; Details says `lead.keyUnheard`; the heard foot `heard.key`; it lasts until the next word |
| 18 | Working, with helpers | Out of scope | a 32 px row in `group.working`: a filled dot in the second ink that breathes (still under reduced motion), the name in the second ink, memory; the pane head says `headline.working` then `helpers.count` in the third ink; Details says `detail.helpers`; the heard foot `heard.helpersStarted`. The waiting dot stays the only coloured mark |
| 19 | Replied | Out of scope | a Resting row with no note; the pane head says `headline.replied` with `clock.minutesBack`; Details says `notify.replied`; the heard foot `heard.replied` |
| 20 | Running, nothing else known | Out of scope | a Resting row with no note; the pane head says `headline.running`; Details says `lead.running`; the heard foot `heard.none` |
| 21 | Ended, with both counts | Out of scope | after the end question's End: the pane head says `headline.ended`; the row joins `group.ended` by the movement rules, its name in the third ink, its end's age as its note, no figure; its terminal's last screen stays readable, the heard foot says `heard.ended`; the column's Running section starts with `end.result` and `end.detached` and lists the listed programs still running; Details shows by itself, with **Dismiss** |
| 22 | Stopped with an error, opened | Out of scope | once opened (before that, state 51): a row in `group.ended` with its name in the third ink and the note `headline.failed` in `--color-danger-text`; the pane head says the same words in the second ink with the age; Details shows by itself: `lead.failed`, **Dismiss**; the heard foot `heard.stopped`; its terminal's last screen stays readable |
| 23 | Ended when Atlas stopped | Out of scope | a row in `group.ended` with its branch and the note `headlineShort.lost`; opened, the pane shows `lead.lost` and `detail.lost` in place of a terminal, with **Start an agent here** and **Dismiss**; the column keeps What changed and Clean up for the worktree |
| 24 | The tool not found | Out of scope | the start dialog keeps its place and shows `error.toolNotOnPath` with **Read settings again**; no row |
| 25 | The limit reached | Out of scope | the start dialog shows `error.limit` (count 40) over forty rows; no row |
| 26 | Refused: switch off, worktree gone, repository not granted, start failed | Out of scope | `error.terminalsOff`, `error.worktreeNotListed`, `error.notGranted`, `error.nothingStarted`; no row; the list is as before |
| 27 | The environment fell back | Out of scope | the row is normal; Details says `detail.environmentLogin` or `detail.environmentSeed` beside the six `rowDetailLabel.*` fields |
| 28 | Atlas hears nothing from this session | Out of scope | a Resting row with the note `headlineShort.noWordYet`; the pane head says `headline.noWordYet`; Details says `lead.noWordYet` and `detail.hearsNothing`; the heard foot `heard.none` |
| 29 | Forty rows, one terminal | Out of scope | the end of the fold order: no `group.free`, Ended folded to its line (state 61), waiting rows on one line (the note is `headlineShort.*` and the age), the Needs you group pinned while it takes at most half the list, the other groups scrolling under it, `hostedList.below` naming what is out of view; the terminal in the centre; the heard foot with ⌘Esc and `pane.backToRows`; room is kept for up to four panes (W4) |
| 30 | The column's details and copy press | Out of scope | the column showing Details in place of its sections: the full sentence, `side.heardWhen`, the hour strip (step 2), the folder and `side.beganAt`, the six `rowDetailLabel.*` fields and `start.folder` with the exact folder; **Copy as text**, then `detail.copied`; **End** for a live agent; `pane.openRowDetail` again, or Escape, brings the sections back |
| 31 | The Mac's memory, in the list's foot | Out of scope | the list's foot, one 32 px line: `foot.macMemory` at the left and `foot.agents` at the right, in the third ink, `foot.agentsCpu` as its tooltip, from Work status's existing load reading |
| 32 | History cut at the memory ceiling | Out of scope | the row is normal; Details says `detail.linesDropped` or `detail.screenCleared` |
| 33 | Next-waiting key, none waits | Out of scope | `next.none` in the app's toast, announced; no Needs you group is drawn, so no chip; focus stays where it was |
| 34 | The quit question | Out of scope | over whatever screen is open: `quit.question`; **Stay** is the default and takes Return, **Quit** is the danger button |
| 35 | The update offer with agents alive | Out of scope | today's offer, its title as today and its body replaced by `update.agentsThatEnd`; install or later, as today |
| 36 | A narrow window | Out of scope | at 1440 × 900 with the column closed: the terminal takes its room and the pane head shows `pane.commits`, `pane.uncommitted`, `changes.open` and `pane.columnOpen`. At 1040 × 720 (the accepted picture's second drawing): the list at 312 px beside the terminal, the column closed, Ended folded to `hostedList.below` when it does not fit; opening the column hides the list (state 44), and closing it brings the list back; the terminal keeps at least 80 columns |
| 37 | Another system's one line | Out of scope | on Windows and Linux, Workshop as today plus `panel.otherSystems`; no switch, no Terminal seat, no start press |
| 38 | Notifications off, macOS not yet asked (step 2) | Out of scope | the Terminal section: `switch.label` with `switch.on`, **Turn off**, `switch.offNote`, then `notify.needsYouSetting`, off, with `notify.macWillAsk`; turning it on asks macOS |
| 39 | macOS refused notifications | Out of scope | the Terminal section: the setting back off, `notify.macRefused` with `notify.openNotificationSettings`, which opens that pane of System Settings; the person turns them on there and ticks the setting again |
| 40 | Notifications on | Out of scope | the Terminal section: the setting on, and `notify.finishedTurns`, off; a new wait raises `notify.title` with its `notify.<reason>` |
| 41 | A notification clicked | Out of scope | Atlas comes forward on the Terminal seat with that session selected; nothing is typed |
| 42 | The end question | Out of scope | over a dim: `end.question`, `end.stops`, `end.keeps`; **Keep running** is the default and takes Return and Escape, **End** is the danger button |
| 43 | The worktree picker | Out of scope | under **Start agent**: `startPicker.title` per repository, each worktree without a hosted agent with `startPicker.newestCommit` or `startPicker.mainFolder`, the first focused, `startPicker.hint`, **Close**; Enter or a press opens state 4; with none, `startPicker.none` |
| 44 | The list hidden at 1040 × 720 | Out of scope | the column open beside the terminal, its first line `side.hidList`; closing the column brings the list back |
| 45 | The ended group | Out of scope | the last group, `group.ended`: rows with the name in the third ink, one note each (the end's age; `headline.failed` in `--color-danger-text`; `headlineShort.lost`) and no figure; opening one shows Details by itself with **Dismiss** and, with two or more ended rows, **Dismiss all**; folded to one line when the list is short (state 61) |
| 46 | The column closed | Out of scope | the terminal takes the room; the pane head shows `pane.commits` and `pane.uncommitted` before `changes.open`; the toggle reads `pane.columnOpen`; the feet and the dots stay |
| 47 | Commits and files unreadable | Out of scope | What changed says `side.changesUnread` and Clean up `side.cleanupUnread`; Running as usual; closing and opening the column reads again |
| 48 | The worktree on the base branch | Out of scope | What changed has no `side.committed` group, since no commit is ahead of the base; the files not committed as usual |
| 49 | Sessions in two or more repositories | Out of scope | the four groups span every repository, each keeping its order; a row's title names its repository; `group.free` and the picker stay per repository; ⌘J spans all |
| 50 | The switch turned off with agents running | Out of scope | the Terminal seat stays while any hosted session lives, with **Start agent** refused (`error.terminalsOff`); the seat leaves the view switch when the last row is dismissed; the Terminal section says `switch.off` with **Turn on** |
| 51 | Stopped with an error, not opened since | Out of scope | the first row of `group.waiting`, 52 px: a danger dot, the name in the first ink at the heavier weight, and under it `headline.failed` with `clock.minutesBack`; it counts in the group's label and the header; ⌘J reaches it first; with notifications on, one notification, `notify.titleFailed` with `notify.failed`; opening it makes it state 22 |
| 52 | The column's Running section | Out of scope | `side.running` with `side.columns`; `side.self`, then a row per listening program (its kind and ports), then a row per remaining kind with its count; memory on the first edge, CPU on the second; the stop icon on hover or focus of a one-program row; more than eight rows end in `side.more` |
| 53 | The load reading is off | Out of scope | no row in the list has a figure; the list's foot says `foot.loadOff`; Running says `side.loadOff` and lists nothing; the person turns it on under What this screen reads in Workshop's header |
| 54 | The column's Clean up section, counted | Out of scope | `side.cleanup` with the total; a row per build folder with its size, largest first; **Move to Trash** |
| 55 | Clean up, still counting or over the ceiling | Out of scope | while counting: the folders listed, sizes filling in, the total reading `side.measuring`, **Move to Trash** not yet pressable; over the ceiling: that folder's size and the total read `side.sizeAtLeast`, and the press works |
| 56 | The Trash question | Out of scope | over a dim: `trash.question`, `trash.what`, `trash.restore`; **Keep** is the default and takes Return and Escape, **Move to Trash** is the danger button |
| 57 | After a move to the Trash | Out of scope | Clean up read again without the moved folders (not drawn when none is left); `trash.done` in the app's toast; or, staying in the section until its next reading, `trash.partial` or `trash.failed` |
| 58 | What changed, with a file another agent changed too | Out of scope | `side.changed` with the lines added and removed; `side.uncommitted` and `side.committed` groups with counts; file rows with lines on the two edges, `side.newFile` on an untracked file; the shared file is a 52 px row whose second line is `side.overlap` (or `side.overlapMany`), a press that opens that agent; more than twenty rows end in `side.more` |
| 59 | The stop question, and what follows | Out of scope | over a dim: `stop.question`, `stop.what`; **Keep running** is the default and takes Return and Escape, **Stop** is the danger button; then the row leaves, or the app's toast says `stop.stillRunning` or `stop.gone` |
| 60 | Worktrees with no agent, in the list | Out of scope | after the four groups, while room is left: `group.free`, a 32 px row per worktree with its branch in mono and its newest commit's age as its note, no dot and no figure; a press, or Enter, opens state 4; the first thing to leave when the list is short |
| 61 | Ended folded, or groups out of view | Out of scope | one 28 px line above the list's foot: `hostedList.below` with `group.ended` and its count, a press that opens the group and scrolls to it; when the list scrolls under Needs you, the same line names each group out of view with its count |
| 62 | The Mac's memory is tight | Out of scope | the list's foot: `foot.macMemory`, then `foot.memoryTight` or `foot.memoryLow` in the same ink, no colour; `foot.agents` at the right |
| 63 | The Terminal section of Settings (step 1) | Out of scope: the website's Settings lists no such section | in the app's Settings, under "This computer" after Agents: the section's title and purpose line; `switch.label` with `switch.on`, **Turn off** and `switch.offNote`, or, with the switch off, `switch.off` and **Turn on** (state 2); no notification setting before step 2; Settings search finds the switch by `switch.label`; Escape closes Settings and the focus returns to where it was |

## Copy

English below. Korean is exact and Japanese and Chinese are drafted, in
`messages/{en,ko,ja,zh}/hostedSessions.json` (documents stay English). No headline takes a parameter
other than a count. All keys are under the namespace `hostedSessions`, except the two
`nav.settingsMenu.*` rows, which the slice that draws the Settings section adds to
`messages/{en,ko,ja,zh}/nav.json`: a section key there must name a section that is drawn.

| Key | Where it appears | English |
|---|---|---|
| `seat.terminal` | the view switch's first seat, with the switch on | Terminal |
| `panel.title` | the agent list's accessible name | Agents started here |
| `panel.empty` | the list with no session | No agent is running in an Atlas terminal. Choose a worktree and press Start an agent here. |
| `panel.leaveTerminal` | the ⌘Esc hint's accessible name | Press {shortcut} to leave the terminal. |
| `panel.otherSystems` | Windows and Linux | Atlas starts agents in terminals on macOS only. On this computer, Workshop still shows the agents you start in your own terminal. |
| `hostedList.count` | the list head; `<n>` marks the count, drawn in the third ink | `Agents <n>{count}</n>` |
| `hostedList.start` | the list head's press, which opens the worktree picker | Start agent |
| `group.waiting` / `group.working` / `group.resting` / `group.ended` | the four group labels; `<n>` marks the count | `Needs you <n>{count}</n>` / `Working <n>{count}</n>` / `Resting <n>{count}</n>` / `Ended <n>{count}</n>` |
| `group.free` | the label over the worktrees with no agent (not drawn) | `Worktrees with no agent <n>{count}</n>` |
| `hostedList.below` | the line above the list's foot for a folded Ended group and for groups out of view; `{parts}` is those groups' labels joined by commas | Below: {parts} |
| `hostedList.clearEnded` | Details of an ended agent, when two or more have ended | Dismiss all |
| `foot.macMemory` | the list's foot, at the left | Mac memory {used} / {total} GB |
| `foot.agents` | the list's foot, at the right | Agents {amount} GB |
| `foot.agentsCpu` | the list foot's tooltip | Agents' CPU {percent}% |
| `foot.memoryTight` / `foot.memoryLow` | after the Mac figure, only while macOS reports memory pressure above normal, at its two levels | Memory is tight / Memory is very low |
| `foot.loadOff` | the list's foot when Work status's load switch is off | Memory reading is off |
| `seat.settings` | the text press under the empty seat's worktrees; opens the Terminal section of Settings | Terminal settings |
| `nav.settingsMenu.section.terminal` | the section's name in Settings' list and its heading | Terminal |
| `nav.settingsMenu.sectionPurpose.terminal` | under that heading | Whether Atlas may start agents in its terminals on this computer. Saved on this computer. |
| `clock.waitMinutes` / `clock.waitHours` | after the headline on a waiting row and in the pane head; hours from 60 minutes | {count}m / {count}h |
| `clock.minutesBack` / `clock.hoursBack` / `clock.yesterday` | an ended row's note; after `headline.failed` and `headline.replied`; a picker row's and a free worktree's last commit; under a minute, Work status's `monitor.justNow` | {count}m ago / {count}h ago / yesterday |
| `helpers.count` | the pane head after `headline.working`, in the third ink | {count, plural, one {# helper agent} other {# helper agents}} |
| `pane.commits` / `pane.uncommitted` | the pane head, while the column is closed and there is room | Commits {count} / Uncommitted files {count} |
| `pane.columnOpen` / `pane.columnClose` | the column toggle's accessible name and tooltip; the second also on the column's close press | Show this agent / Hide this agent |
| `pane.backToRows` | after ⌘Esc at the heard foot's right end, both as plain text | Back to list |
| `pane.openRowDetail` | the column's foot; pressing it shows Details in place of the sections | Details |
| `heard.label` | the heard foot under the terminal | Heard by Atlas |
| `heard.none` | the heard foot before any word | Nothing heard yet |
| `heard.started` / `heard.prompt` / `heard.toolDone` / `heard.helpersStarted` | the heard foot, one name per word, with its clock time (step 2) | Started / Got your prompt / Tool finished / Started {count} helper agents |
| `heard.approval` / `heard.question` / `heard.planDecision` / `heard.toolForm` | same | Asked for approval / Asked a question / Offered a plan / A tool asked for input |
| `heard.replyFailed` / `heard.limitEnded` / `heard.signIn` / `heard.replied` | same | Reply failed / Usage limit reset / Asked to sign in / Replied |
| `heard.key` / `heard.ended` / `heard.stopped` | same, for a key and the end of the program | You pressed a key / Ended / Stopped with an error |
| `side.title` | the column's heading | This agent |
| `side.hidList` | the column's first line, when it hid the list | The window is narrow, so the agent list is hidden. Close this column to see it again. |
| `side.heardWhen` | under Details' sentence | Heard at {time}. |
| `lead.working` / `lead.readyFirst` / `lead.running` | Details' sentence | It is working. / It is ready. Type your first prompt in its terminal. / It is running. Atlas can tell nothing else about it. |
| `lead.keyUnheard` / `lead.noWordYet` | same | You pressed a key in its terminal. Atlas has heard nothing since. / No word from this agent yet. Look at its terminal. |
| `lead.several` / `lead.failed` / `lead.lost` | same | {count} things need you. / It stopped with an error. Its last screen is still in the terminal. / It ended when Atlas stopped. |
| `side.hour` / `side.now` | the hour strip's two ends, in Details (step 2) | States heard over the last hour / now |
| `side.hourSentence` | under the hour strip, and its accessible name; `{parts}` joins the `hour.*` parts that are not zero | Last hour: {parts} |
| `hour.working` / `hour.needs` / `hour.idle` / `hour.unknown` | the parts of that sentence | working {count} min / needing you {count} min / waiting for a prompt {count} min / no word {count} min |
| `side.running` | the column's first section | Running |
| `side.columns` | over that section's two figure edges; `<m>` and `<c>` mark the two cells, and a space inside a mark is not drawn | `<m>Memory</m><c>CPU</c>` |
| `side.self` | its first row, the agent tool's own processes | Agent |
| `side.stop` | the stop icon's accessible name and tooltip, with the row's name | Stop {name} |
| `side.loadOff` | in place of that section's rows when the load switch is off | Atlas is not reading memory or CPU, so no figures show. Turn the reading on under What this screen reads, at the top of Workshop. |
| `side.cleanup` / `side.trash` | the second section's label and its press | Clean up / Move to Trash |
| `side.measuring` / `side.sizeAtLeast` | in the total's place while sizes are counted; a size whose count reached its ceiling | Counting / at least {size} |
| `side.cleanupUnread` | in place of that section's rows when the reading failed | Atlas could not read this worktree's build folders. Close and open this column to read them again. |
| `side.changed` | the third section's label | What changed |
| `side.uncommitted` / `side.committed` | its two sub-labels; `<n>` marks the count | `Not committed <n>{count}</n>` / `Committed <n>{count}</n>` |
| `side.overlap` / `side.overlapMany` | the second line of a file another hosted agent also changed, with that agent's name, or the count for two or more | ‘{name}’ changed it too / {count} other agents changed it too |
| `side.newFile` | the note of a file Git does not track yet | new file |
| `side.more` | under a cut list | {count} more |
| `side.nothingChanged` | What changed with no changed file | Nothing has changed yet. |
| `side.changesUnread` | in place of What changed's rows when Git could not be read (not drawn) | Atlas could not read this worktree's commits and files. Close and open this column to read them again. |
| `side.beganAt` | under the folder, in Details | Started at {time} |
| `switch.off` | the switch's line above the board in By folder, off | Atlas does not start agents on this computer. |
| `switch.turnOn` | its press | Turn on |
| `switch.confirmQuestion` | the confirm's title | Let Atlas start agents on this computer? |
| `switch.confirm` / `switch.cancel` | the confirm's presses | Turn on / Cancel |
| `switch.label` | the switch's label in the Terminal section, and its name in Settings search | Let Atlas start agents |
| `switch.whereOff` | the confirm's last sentence, plain text | You can turn this off in Settings, under Terminal. |
| `switch.on` | under `switch.label` while the switch is on | Atlas can start agents on this computer. |
| `switch.turnOff` | its press | Turn off |
| `switch.offNote` | under it | Turning this off stops new starts. Agents already running keep running until you end them. |
| `consent.files` | the confirm and the start dialog | The agent can read and change your files, starting in this worktree, as in your own terminal. Folders you allowed Atlas open for it without asking. |
| `consent.endsOnQuit` | same | The agent ends when Atlas quits. |
| `consent.talkNotRead` | same | Atlas does not read what you and the agent say to each other. |
| `consent.rebuildEnds` | same, development build only | This development build restarts when its code changes, and agents started in it end then. |
| `start.button` | each worktree in the Terminal seat's centre, each room in By folder, a lost session's pane; the accessible name of a `group.free` row | Start an agent here |
| `startPicker.title` | the worktree picker and the empty centre, per repository | {repo}: {count, plural, one {# worktree} other {# worktrees}} with no agent |
| `startPicker.newestCommit` / `startPicker.mainFolder` | a picker row's right side | last commit {ago} / main folder |
| `startPicker.hint` / `startPicker.close` | the picker's foot | Asks once before starting / Close |
| `startPicker.none` | the picker with nothing to start (not drawn) | Every worktree Git lists already has an agent here. |
| `start.title` | the start dialog | Start {tool} in {branch} |
| `start.name` / `start.nameHint` | the start dialog's optional field and the line under it | Name (optional) / Shown in the agent list in place of the branch. Up to 20 characters. Atlas does not pass it to the agent. |
| `start.folder` | the dialog's folder label, and the folder's label under the column's details | Folder |
| `start.confirm` / `start.cancel` | the dialog's presses | Start / Cancel |
| `start.starting` | Start while starting | Starting |
| `start.environment` | the dialog's detail | Your shell's settings were read at {time}. Variables a folder hook adds when you enter a folder are not included. |
| `start.readSettingsAgain` | its press | Read settings again |
| `headline.ended` | the pane head | Ended |
| `headline.failed` | the second line of an unopened failed row; the note of an opened one; the pane head | Stopped with an error |
| `headline.lost` | the pane head | Ended when Atlas stopped |
| `headline.noWordYet` | the pane head | Look at its terminal. No word yet |
| `headline.signIn` | a waiting row's second line; the pane head | Waiting for you to sign in |
| `headline.replyFailed` | same | The reply failed |
| `headline.limitEnded` | same | The usage limit has reset |
| `headline.question` | same | Waiting for your answer |
| `headline.planDecision` | same | Waiting for you to approve the plan |
| `headline.toolForm` | same | Waiting for input to a tool |
| `headline.approval` | same | Waiting for your approval |
| `headline.several` | same, two or more reasons | Waiting on {count, plural, one {# thing} other {# things}} |
| `headline.keyUnheard` | the pane head | Key pressed. No word since |
| `headline.working` | the pane head | Working |
| `headline.readyFirst` | the pane head | Ready. Waiting for your first prompt |
| `headline.replied` | the pane head | Replied. Waiting for your next prompt |
| `headline.running` | the pane head | Running |
| `headlineShort.approval` / `headlineShort.question` / `headlineShort.planDecision` / `headlineShort.toolForm` | a waiting row's note once the list has put it on one line, before the age | Approval / Question / Plan / Tool input |
| `headlineShort.signIn` / `headlineShort.replyFailed` / `headlineShort.limitEnded` / `headlineShort.several` | same | Sign in / Reply failed / Limit reset / {count} things |
| `headlineShort.noWordYet` / `headlineShort.keyUnheard` / `headlineShort.working` / `headlineShort.readyFirst` / `headlineShort.replied` / `headlineShort.running` | the first two are a Resting row's note; the other four are not shown in this slice | No word / No word / Working / Ready / Replied / Running |
| `headlineShort.ended` / `headlineShort.failed` / `headlineShort.lost` | the third is a lost row's note in Ended; the first two are not shown in this slice | Ended / Error / Ended with Atlas |
| `detail.noWordYet` | Details | It may be asking whether to trust this folder, or its hooks are off. |
| `detail.helpers` | Details' sentence while helpers work | {count, plural, one {# helper agent it started is} other {# helper agents it started are}} working. |
| `detail.lost` | a lost session's pane | Atlas stopped without quitting: a crash, a forced quit or a rebuild. The agent's terminal closed with it. Programs it left may still be running; they show as processes in the By folder view. To continue, start the agent in this worktree again and use its own resume. |
| `detail.environmentLogin` | the column's details | Your shell's interactive settings did not finish loading, so the agent got your login settings only. Tools those settings add may be missing. |
| `detail.environmentSeed` | the column's details | Your shell's settings did not finish loading, so the agent got a minimal environment. Tools your settings add may be missing. |
| `detail.hearsNothing` | Details | Atlas hears nothing from this session: the folder for its notices could not be made on this Mac. The row cannot say why the agent waits; look at its terminal. |
| `detail.linesDropped` | the column's details | This terminal reached its 10 MiB memory limit. Older lines were dropped; {count, plural, one {# line is} other {# lines are}} kept. |
| `detail.screenCleared` | the column's details | This terminal's screen alone passed its 10 MiB memory limit and was cleared. The agent keeps running, and its next output draws again. |
| `detail.copy` | Details' press, at its left | Copy as text |
| `rowDetailLabel.life` / `rowDetailLabel.evidence` / `rowDetailLabel.helpers` | the first three field labels in the column's details | Life / Evidence / Helpers |
| `rowDetailLabel.wordsIgnored` / `rowDetailLabel.environmentReadFrom` / `rowDetailLabel.agentToolVersion` | its next three | Words ignored / Environment read from / Agent tool version |
| `detail.copied` | after it | Copied. The text holds what this detail shows, never what the terminal showed. |
| `end.button` | Details, at its right, for a live agent; the end question's danger press | End |
| `end.question` | the end question's title | End the agent in {branch}? |
| `end.stops` / `end.keeps` | its two sentences | The agent and the programs it started end. Its work stops where it is. / The folder's files and commits stay. Its {count} uncommitted files are not deleted. |
| `end.keep` | its default press | Keep running |
| `end.result` | the top of the column's Running section after End | Ended {count, plural, one {# program} other {# programs}}. {running, plural, one {# listed program is} other {# listed programs are}} still running. |
| `end.detached` | under it, always | Programs the agent detached earlier may still be running, and Atlas cannot see them. |
| `end.dismiss` | Details of an ended, failed or lost agent, at its right; a lost session's pane | Dismiss |
| `trash.question` | the Trash question's title | Move {size} from {branch} to the Trash? |
| `trash.what` / `trash.restore` | its two sentences | These are {count, plural, one {# folder} other {# folders}} of build output and caches that Git ignores. Your committed and uncommitted files stay. / You can put them back from the Trash. A program that is using one of these folders may build it again or fail. |
| `trash.keep` | its default press; its danger press is `side.trash` | Keep |
| `trash.done` | the app's toast after every folder moved | Moved {size} to the Trash. To undo, open the Trash in Finder and choose Put Back. |
| `trash.partial` | in Clean up, when some folders did not move | Moved {moved} of {count} folders to the Trash. The others changed after Atlas listed them or could not be moved, and are still in place. |
| `trash.failed` | in Clean up, when none moved | Nothing was moved: macOS could not put these folders in the Trash. They are still in place. Check that this disk has a Trash, then try again. |
| `stop.question` / `stop.what` | the stop question's title, with the row's name, and its sentence | Stop {name}? / Atlas asks the program to end. The agent keeps running and may start it again. |
| `stop.confirm` | its danger press; its default press is `end.keep` | Stop |
| `stop.stillRunning` | the app's toast when the program still runs two seconds later | {name} is still running. It did not act on the request to end. Try again, or stop it in the agent's terminal. |
| `stop.gone` | the app's toast when the program had ended or changed | Nothing was stopped: that program has already ended or is no longer the one Atlas listed. |
| `changes.open` | the pane head, at every width | Open in Changes |
| `next.label` | the key's label, and the ⌘J chip's accessible name and tooltip | Next agent that needs you |
| `next.none` | the app's toast and the announcement, when none waits | No agent needs you right now. |
| `quit.question` | the quit question | {count, plural, one {# agent will end.} other {# agents will end.}} Quit Atlas? |
| `quit.quit` / `quit.stay` | its presses | Quit / Stay |
| `update.agentsThatEnd` | the update offer | Installing ends {count, plural, one {# agent} other {# agents}} running in Workshop. |
| `notify.title` | a notification's title (step 2) | The agent in {branch} needs you |
| `notify.signIn` | its body, per reason, and Details' sentence | Its agent tool asks you to sign in. |
| `notify.replyFailed` | same | Its reply failed. Look at its terminal. |
| `notify.limitEnded` | same | Its usage limit has reset. It continues when you tell it to. |
| `notify.question` | same | It asks you a question. Answer it in its terminal. |
| `notify.planDecision` | same | It offers a plan for you to approve or change. |
| `notify.toolForm` | same | A tool it uses asks for your input. |
| `notify.approval` | same | It asks for your approval. Answer it in its terminal. |
| `notify.replied` | only with finished turns on; always Details' sentence after a reply | It replied and waits for your next prompt. |
| `notify.titleFailed` / `notify.failed` | the notification for an agent that stopped with an error, and its announcement | The agent in {branch} stopped with an error / Its last screen is still in the terminal. |
| `notify.needsYouSetting` | the Terminal section's notification setting, off until turned on (step 2) | Notify me when an agent needs you |
| `notify.macWillAsk` | under it, until macOS has been asked | macOS asks once whether Atlas may show notifications. |
| `notify.macRefused` | under it, when macOS refused | macOS does not let Atlas show notifications. Turn them on in System Settings, under Notifications. |
| `notify.openNotificationSettings` | its press | Open Notifications settings |
| `notify.finishedTurns` | the second setting, offered only while notifications are on | Also notify me when an agent finishes a reply |
| `error.toolNotOnPath` | the start dialog | Atlas could not find {tool} on the PATH your shell sets. Check that it is installed and that your shell profile adds its folder to PATH. If you changed the profile just now, press Read settings again. |
| `error.limit` | the start dialog | {count, plural, one {# agent is} other {# agents are}} running, the most Atlas holds at once. End one to start another. |
| `error.terminalsOff` | the start dialog | Atlas does not start agents on this computer. Turn this on in Workshop to start one. |
| `error.worktreeNotListed` | the start dialog | Git no longer lists this worktree, so nothing was started. |
| `error.notGranted` | the start dialog | Atlas no longer has access to this repository, so nothing was started. Choose the repository folder again to grant access. |
| `error.nothingStarted` | the start dialog | The agent did not start, and nothing was left running. Copy as text for the reason. |

The headline strings are seventeen: three for an ended life, one for "no word yet", seven reasons
and one count form, one each for a key, working and running, and two for a reply. A reason's
headline is now the whole plain sentence ("Waiting for your approval"), since the group's label
already says "Needs you"; where this spec, the architecture or the slice plan writes "Needs you"
for a row, it names that family of eight headlines. Every headline has one short form
(`headlineShort.*`), a closed list of its own, never a headline cut in code. A failure reads
"Stopped with an error" in every string. The heard foot names the words that change what a person
would do (a prompt, a request, a finished tool, a reply, helpers starting, a failure, a key, the
program's end) with the `heard.*` names; the other words of the word table (a compaction, a
refusal, a closing word, a notice, a helper's finish) are folded but not named, so the foot skips
them. One thing keeps one word: a helper is always a "helper agent", and Korean uses one word for
each thing in every string. The announcement of a new "Needs you" uses `notify.title` and its
reason's `notify.*` body, and an error's uses `notify.titleFailed` and `notify.failed`, so a
screen reader, a notification and Details say the same words.

No string of this namespace holds a middle dot, a bullet or a pipe; parts that the pictures once
joined with a dot are separate strings set apart by space (`pane.commits`, `pane.uncommitted`) or a
colon (`startPicker.title`). A program's kind in the Running section uses Work status's existing
`load.tool.*` names, never a name read from a command line. Korean is as the accepted picture
draws it, with one change made on purpose: the overlap line says that the named agent "changed it
too" (`side.overlap` in `messages/ko/hostedSessions.json`), because the picture's wording used a
particle that would be wrong after half of all names, and because it states what is true (two
worktrees changed one file) without claiming a conflict. The clean-up press keeps the picture's
words, with the size said once in the label row and once in the question. ja and zh are drafts.
Strings for states the accepted picture does not draw are marked so in the States table, not here.

## Edge cases

- **Zero sessions**: state 3. **One**: one Resting or Needs you row, its terminal beside it, and
  `group.free` under it while room is left. **Forty**: state 29; the 41st start shows
  `error.limit`; forty heard lists hold at most 240 KiB. Forty rows in this look were never drawn:
  an earlier drawing of the same four groups, with other row heights, showed nine waiting rows and
  six of eighteen working rows at 1440 × 900, so the count that fits is unknown until W3's capture.
- **The column's counts.** *Running*: an agent with no other program shows `side.self` alone; a
  build with hundreds of processes of one kind is one row with its count; more than eight rows end
  in `side.more`. *Clean up*: no build folder, no section; one folder, one row and the press; a
  folder of more than 300,000 entries reads `side.sizeAtLeast`. *What changed*: no change,
  `side.nothingChanged`; more than twenty files, the uncommitted first, then `side.more`; a binary
  file has empty cells; a renamed file counts under its new name; more than 2,000 changed paths in
  a worktree, and no overlap is claimed for it.
- **An hour strip with under an hour**: the strip is drawn against the full hour, empty
  before the start, and `side.hourSentence` counts only the minutes since the start. **Longest
  names**: a branch over 120 bytes and a worktree id over 64 are cut with a mark, never inside a Hangul syllable; a repository's path appears once in the
  session list, and 40 rows on the longest-names fixture fit in 32 KiB (budget 11). A given name of
  20 characters fits the 312 px list beside one note and the figure; a note gives way before the
  name is cut.
- **First run**: the switch is off and nothing new starts, loads or opens a socket until the first
  start (budget 22). The first start captures the shell's environment once for the app's run.
- **Hangul**: typed Korean commits each syllable once and Enter while composing does not send early
  (P2, then W2); the name field counts a Hangul syllable as one character and never cuts one while
  it is being composed; a Hangul branch, name or file name is drawn whole or cut between syllables,
  with the whole text in its title; decomposed Hangul output is counted in the memory ceiling.
- **A moved, renamed or unreadable folder**: a worktree Git no longer lists is refused at start
  (`error.worktreeNotListed`); a repository no longer granted is refused (`error.notGranted`), and
  at the next start its lines are deleted unshown. A worktree removed while its agent runs keeps
  its row until the agent ends; its column says `side.changesUnread` and `side.cleanupUnread`. A
  build folder that was removed, renamed, replaced by a symlink or added to Git between the
  listing and the press is not moved (`trash.partial`). A disk with no Trash moves nothing
  (`trash.failed`).
- **Two acts at once**: Start is not pressable twice while starting; End pressed twice ends once;
  quit while an End waits shares that one wait; a second Quit while the question is open quits; a
  row whose group changes while the pointer is in the list stays in place until the pointer
  leaves; ⌘J pressed while a question is open does nothing until it is answered; the switch changed in Workshop while Settings is open is followed by the Terminal section at once, and the last answer wins. Move to Trash
  pressed twice moves once, and a press while sizes are still counted is not possible; Stop
  pressed twice signals once; an agent that builds while its build folder goes to the Trash may
  fail its step, which the question says before.
- **Offline**: Atlas needs no network, for the terminals or for any of the column's readings. The
  agent tool may; a failed reply shows `headline.replyFailed` once its word arrives.
- **A damaged or newer file**: a truncated settings or line file starts the app with the switch off
  and no rows; a file with a higher format number is never rewritten.

## Out of scope

- Creating a worktree, merging or removing one: a press that writes Git needs its own exception
  and record (architecture 7.10).
- A first prompt, or any text Atlas composes into a terminal: nothing the person typed may appear
  in a process's arguments. The given name is in Atlas's memory only.
- Answering from the row or from a notification: the request would have to be read from a payload,
  which the helper never reads.
- Changes on one worktree, a diff's text, opening a changed file from its row, and the map's terms
  for a change: the review step after the beta; the Changes screen has no view of one worktree.
- A session's temp folder in Clean up: Atlas gives an agent no folder of its own, and a `TMPDIR`
  of Atlas's making would change what the tool sees against the person's own terminal and was
  never run on the real tool. The accepted picture draws that row; it is the one row not built.
- Dependency folders (`node_modules`, `Pods`, `.venv`) in Clean up: getting them back needs the
  network and minutes, and a live agent fails without them.
- Deleting for good, emptying the Trash, or cleaning a worktree that has no hosted agent.
- A program's name beyond the closed list of kinds: it would need the command line, which Atlas
  never reads.
- Ports, changes and build folders of sessions Atlas did not start: By folder shows those rooms.
- Renaming an agent after its start, and a name that survives a crash: the name would have to be
  written to the line file, a kept value that needs its own record.
- Today's header in By folder and By session, and the middle dot in Work status's own copy: this
  slice changes the header on the Terminal seat only.
- A gear or a settings popover on the seat, and the Terminal section in the website's, Windows'
  or Linux' Settings: record `634c89c3`; the section governs macOS terminals only.
- A line on the seat that offers notifications when a wait is missed: a nudge is an alarm of its
  own; Later 8 says what would make it next.
- Session inks on this seat: turned down for it by the owner.
- Force end with `SIGKILL`: no program was seen to outlive the closing terminal and `SIGTERM`.
- Survival across quit, update and crash: step 4, with its own spec and record 3.
- Codex: an adapter with its own word table and copy, later.
- An agent starting, typing into or approving a session, or a session Atlas did not start.
- Windows and Linux terminals: one line (state 37).
- System notifications in step 1: they arrive with words in step 2 (N3).
- The hour strip and the heard foot's items in step 1: they draw words, which arrive in step 2
  (N3); in step 1 the heard foot says `heard.none` and Details has no hour strip.
- A per-row activity chart of files changed: it needs a watcher on every worktree, which the
  budgets forbid; the hour strip, from words already heard, is the one chart, for one session.
- Tabs in the column: its three sections are read at one glance; Changes holds the review.
- Moving to the next wait by itself after an answer: Atlas cannot tell that the person answered,
  only that a key was pressed.

## Acceptance criteria

1. **Given** the switch off, **when** every existing Workshop spec runs, **then** each passes
   unchanged, Workshop opens on By folder with its two seats even with `terminal` remembered, and
   the app holds no new socket or thread; **given** it on, **when** the person starts
   an agent on a listed worktree, **then** the stand-in agent runs there with the fixture tool found,
   a fixture found only on the captured shell's `PATH` is found, of two candidates the first on that
   `PATH` wins, no planted app variable is in its environment, and a name typed at start is in the
   row and in no argument, variable, file, log or signal; **and when** the person presses
   `seat.settings` on the empty seat, or ⌘, and then Terminal, **then** Settings shows the Terminal
   section, Turn off there refuses the next start with `error.terminalsOff` and ends no agent, Turn
   on there asks the same question and allows it again, and Settings search for the label finds
   the switch (criteria 1, 12; T1, T4a, T4b tests; W3 spec).
2. **Given** a running session, **when** the person types Korean, Shift+Enter and a multi-line
   paste, **then** each line of P2's checklist passes in the real WebView, typed by the owner (2;
   P2 record, W2 tests).
3. **Given** the stand-in agent's scripts and the paid turn's eighteen words, **when** each word or
   key is folded, **then** every headline equals the expected one, outside the three committed
   differences and the committed pairs, with no clock advanced, for one session and for forty, and
   no headline message takes a parameter other than a count (3, 4, 5, 11; N0, N1 tests, N3 spec,
   W3's message check).
4. **Given** the fixture of the accepted picture (ten agents: three waiting, three working, four
   resting, two ended; state 9 open) at 1440 × 900 and 1040 × 720, **when** the seat is rendered,
   **then**, measured in the page (terminal content left out): (a) the computed colour of every
   text node in the three panes is one of exactly three values, those of
   `--color-text-primary`, `-secondary` and `-tertiary`, and only pane titles, a waiting name and
   the open row's name have the first; (b) the heavier weight is on pane titles, labels and waiting
   names only; (c) the only elements coloured `--color-status-warning` are the waiting dots and the
   header's count, and with a failed agent added the only red is its dot or, once opened, its
   words; (d) every trailing figure in the list ends on one x, within 0.5 px, and every figure in
   the column on one of two; (e) list rows are 32 px and waiting rows 52 px high, column rows 28
   px and its two-line row 52 px, labels 28 px, heads 44 px, groups 20 px and sections 28 px
   apart, and every one of these is a multiple of 4 px; (f) the three feet are 32 px high and their
   text shares one baseline; (g) no text node on the seat, header included, and no string of the
   four `hostedSessions` catalogues holds a middle dot, a bullet or a pipe; (h) no element has a
   border, an outline other than the focus ring, a box shadow or a gradient, except the pane head's
   focus edge; (i) without hover or focus neither the ⌘J chip nor a stop icon is visible, and with
   keyboard focus each is; (j) the list's head holds the count and **Start agent** and no other
   control, and no gear is drawn on the seat; **and when** agents are added up to forty, **then** the list gives way in
   the written order (free worktrees, Ended folded, waiting rows on one line, then scrolling under a
   pinned Needs you group) and no row changes place while the pointer is in the list; **and**
   Open in Changes opens Changes with that row's repository chosen; **and** `pnpm ui:look`
   captures of states 3, 22, 29, 30, 44, 51, 52 to 62 at both sizes, ko and en, are attached to the
   pull request before the owner's walk (6; W3 and W3b browser specs with a geometry and colour
   check per letter, W3's catalogue check).
5. **Given** the six-program script, **when** the person presses End and answers the end question
   with Keep running, **then** nothing ends; **when** they answer End, **then** five programs end,
   the Running section shows `end.result` with 5 and 1 and `end.detached`, within two seconds of
   the test's clock, and no stranger holding the root's old number is signalled; **when** they stop
   one program, **then** only that one gets `SIGTERM`, and a program whose start time changed gets
   none (`stop.gone`); **and**, this slice's recovery proof: **given** a worktree fixture with an
   ignored `build/` of known bytes, an ignored `dist` that is a symlink, `node_modules/`, an
   ignored `.env.local` and one uncommitted file, **when** the person confirms Move to Trash,
   **then** `build/` and nothing else is in the Trash, putting it back restores it byte for byte
   at its place, Keep moves nothing, a folder swapped for a symlink after the listing is not moved
   (`trash.partial`), and no call that deletes is made (7; T3 and F1 tests, F3 tests on a
   temporary Trash, W3b spec, the R2 walk with Finder's Put Back).
6. **Given** a live session, **when** the person presses ⌘Q, closes the last window, or is offered an
   update, **then** the question or the count appears and nothing ends before the answer; **and**,
   the recovery proof: **given** a line file planted as a crash leaves it, **when** the app starts,
   **then** a `headline.lost` row appears for each line naming a granted repository and a listed
   worktree, none for the others, and Dismiss removes it (8; T4b tests, W3 spec, R1, the R2 walk).
7. **Given** a stand-in that prints a marker and one planted in its environment, **when** the
   session runs, is copied as text and ends, **then** neither marker is in any signal, fact sheet,
   log, copied text or file under app data, a wrong token moves no row, a planted session file for
   the stand-in is never opened, planted OSC 8 links with a `file:`, a custom-scheme and a
   `javascript:` address open nothing on a press, the heard list holds only names from the word
   table's closed list and is in no file under app data, and no element of the page is positioned
   or coloured from terminal content: a stand-in that draws a dialog box adds no page element and
   moves none; **and given** a stand-in that listens on two ports, changes three files (one also
   changed in a second hosted worktree) and leaves a build folder of known size, **then** the
   column shows those ports, those lines per file, that one overlap and that size and nothing
   else, a marker planted in the stand-in's arguments, in a changed file's text and in a file
   inside the build folder appears nowhere, no file is opened by the size walk, and 40 silent
   sessions for a minute cause no Git process and no walk (9, 10; T4b, N2, W2, F1, F2, F3 tests,
   W3 and W3b specs).
8. **Given** three sessions on "Needs you" that began waiting in a known order and one that stopped
   with an error and was not opened, **when** the person presses ⌘J from the list, from By folder
   and from inside a terminal, or presses the ⌘J chip, **then** the Terminal seat shows the failed
   one first, then the oldest wait with the focus in its terminal, then the next; the header counts
   four, and three once the failed one was opened and stands in Ended; a key pressed in a terminal
   moves no row; a state that lasted under 5 seconds moved no row, and a new wait moved its row at
   once; with none waiting `next.none` is announced and nothing opens (15; W3 keyboard-only spec);
   **given** the 40 scripts, **when** they run with notifications off, then turned on in Settings' Terminal
   section, then with finished turns on, **then** off raises none and asks macOS nothing, on raises one per wait naming its
   reason and one per error, with no given name and no marker from the vault or the agent in its
   body, finished turns add `notify.replied`, and a click opens that terminal and sends nothing
   (16; N3 tests, R2 walk).

## Risks

Assume it shipped and failed. The three likeliest reasons:

1. **The built seat still does not satisfy.** The owner accepted the picture saying so, and one
   state of sixty-two was drawn in this look. *Answer:* criterion 4 turns the picture's rules into
   measurements a build can fail, and attaches captures of the states never drawn before the walk;
   every value is a token, so a change after the walk is a token or a rule here, not a redraw; the
   walk on the real app, not another picture, decides what improves next.
2. **The rows say the wrong thing on the real tool.** Part of the word table rests on the tool's
   reference, not on a run. *Answer:* the table is data in the start plan; the first minutes of the
   walk decide between it and the reserve table (R2); N1 replays the paid turn; the walk counts every
   wrong headline, and if that count is the larger annoyance the word table comes before survival.
3. **The person loses something they needed.** A rebuild or a crash ends every agent; a move to the
   Trash takes a folder a running build was using; a stop ends the wrong program. *Answer:* the
   question at Quit and at the last window, the count on the update offer and the "Ended when Atlas
   stopped" rows; for the acts, one question each with the safe answer as default, a closed list of
   folder names with Git's own verdict, a second check just before, the Trash and never a delete,
   and criterion 5's proof that Put Back restores every byte. The walk counts losses of each kind.

## Slices

The slice plan's steps 1 to 3, as it gives them, except W4, which is under Later here, and
W3b and F1 to F3, which this spec adds for the accepted picture's column; the slice plan stays the
owner of the others and takes these four in its next revision. W3 comes first and stands alone;
then F2, F1 and F3 in that order (Ranked before chosen), each with its section in W3b, and each
only after its exception row below is written.

### Step 1: a terminal in Workshop

| Slice | Owns | Needs | Done when (each can fail) | Builder |
|---|---|---|---|---|
| **C0** contract seed | `src-tauri/crates/atlas-contract/**`; `src-tauri/src/core/**` (the table of names, the fan-out, the legacy list, the generator test); `src-tauri/src/commands/` with `mod.rs`, `signals.rs` and the empty `sessions.rs` that T4b fills; `src/shared/contract/**`; one commit, handed to the in-flight lead, that renames `src/shared/lib/open-vault/open-vault-protocol.ts` into `src/shared/contract/vault.ts`, changes its seven importers and the export path in `open_vault/bindings_tests.rs`, and adds entries for the two merged commands | P1, P4 | an entry or a contract type changed without regenerating fails the Rust test; a normal build's dependency tree holds no `ts-rs`; a topic with a text field does not compile; a handler built from the wrong entry does not compile; every name in `generate_handler!` is an entry or on the legacy list, and deleting a line from the list without adding an entry fails; the renamed vault file is byte-identical to before (`git diff -M` shows a pure rename); a late subscriber to the fan-out receives the present; **after two reloads of a window the fan-out holds one sink for it**, and the slice's report says whether a Tauri channel reports that its page is gone; one signal is at most 100 bytes; `core/` names no `tauri`; **from P1's design note (quoted in the brief): each entry declares how its argument travels (`Input`, `Nothing`, `Named("request")` for `open_vault_search`, `Raw` for `open_vault_snapshot`); the `command!` macro takes `|input, services…|` with the input first and refuses `rename` and a private handler; `topics!`, `command!` and `stream!` live in `atlas-contract`, which still has no `tauri` dependency; `Built` is a list of signals; the must-not-compile cases run under `trybuild` (a new dev-dependency the pull request explains), because a `compile_fail` doctest passes for the wrong reason; IPC tests use `tauri://localhost`** | Opus |
| **A0** the stand-in agent | `src-tauri/crates/stand-in-agent/**` (tests only; not in `externalBin`) | P0 | driven by a script file, it prints; asks the start-up queries; switches to the alternate screen, the four mouse modes, focus reporting and bracketed paste; opens a "dialog" that waits for a key, one that needs three keys, and two at once; starts a helper that does the same; stops working on Escape without a closing word; sits at a prompt after start; leaves the six programs of section 12 behind; exits by itself on a scripted step; ignores `SIGTERM` when its script says so; and, given a program path, runs it with a word (for step 2). **Its script states at every step what is truly open**, and the crate exposes that to tests. Each step is seen by the crate's own test over a plain PTY | Sonnet, with one independent review: every later criterion trusts this program |
| **N0** the status types | `src-tauri/crates/session-progress/**`: `lib.rs`, the manifest with every dependency N1 will need, the types of 3.7 (`HostedSessionStatus`, `Waiting`, the enum `WaitReason` and the set of them `WaitReasons`, `Headline`), the word-table types, the headline table as a function, and empty modules `fold` and `keys` for N1 | P0 | the seven rows of 3.7's table, each a test, including a named reason open together with `key_unheard`, and row 6 in both its forms (no turn yet; a turn replied); the types generate TypeScript behind the `bindings` feature; a headline is a closed enum and the function takes no clock; the crate carries the family's lint file | Sonnet |
| **T1** terminals: start and environment | `src-tauri/crates/session-terminals/**`: `lib.rs`, the manifest with every dependency T2, T3 and N2 will need, `start/`, `environment/`, and empty modules `screen`, `ending`, `notices` | P0 | zsh and bash each give an environment with the fixture tool on its `PATH`; the shell runs in the home folder and the printing command is called by its absolute path (an alias for it in the profile changes nothing); a profile that prints noise is handled by the markers; a profile that hangs falls back to login-only and then the seed, with a clock the test owns, and the result says which; a variable planted in the parent's environment is absent from the child; a folder named with a space, a quote and `$(…)` is the child's working folder and nothing else runs; a program that is not an absolute path is refused; the child is the leader of its own terminal session; **the start returns the root's pid with its start time, and a root that has already exited is reported as that**; the capture is a function the caller may call once and reuse (budget 21 is T4a's); the crate has no async runtime in its closure | Opus, reviewed |
| **T2** terminals: the screen | `session-terminals/src/screen/`; committed fixtures (bytes and the cells they must produce) | T1, A0 | one answer per query, attached or not; **a table in the module lists every event the model can raise with its one allowed reaction, and a test walks it: a clipboard read is never answered, a clipboard write is ignored, a title report is not answered, a title is not kept**; a synchronized update whose end mark never comes is applied after 150 ms of the test's clock (through the library's timeout hook), and with no update open the reader has no deadline; no reply holds text a program supplied; the snapshot writer (this slice writes it; the model has none) restores the screen, history, the alternate screen, mouse modes, focus reporting and bracketed paste; attach at every byte offset of the hand-written start-up stream ends in the same screen, no byte twice and none missing; a reader that stops acknowledging gets a fresh snapshot later and the PTY was never left unread; **4 MiB of a device-attributes query fed to a model whose program never reads leaves at most 64 KiB of answers waiting, the rest dropped and counted, and a write of typed input is at most 64 KiB**; **budget 3, the hard ceiling**: under a counting allocator, one session's model and parser hold at most 10 MiB at every step (10.5 during a rebuild) on each of these fixtures, 4 MiB fed: agent-like output at 120x40, 200x40 and 250x100; a pane asked for at 300x100 (clamped to 250x100); every cell with one combining mark, with five, and decomposed Hangul; a new 900-byte link on every cell; half a million marks on one cell; a 4 MiB string sequence that never ends; 6,000 titles set and pushed; a 1.9 MiB synchronized update, plain and full of marks; resizes 120 to 200, 200 to 80, 200 to 250 and 80 to 300. Forty sessions of the ordinary fixture hold at most 220 MiB and forty of the worst at most 410 MiB. History never passes 1,000 lines; when it is cut the result says how many lines were kept, and a model that had to be emptied says so. The crate pins the model library and its parser to exact versions and one test asserts the cell's size (the program of experiment E24, kept outside the repository, is the starting point and its result file the expected numbers); **budget 5**: bytes held for an attachment never pass 256 KiB, and a model with no attachment holds no outgoing buffer; fixtures hold no recorded output of a real agent; **a panic planted in one session's reader or writer ends that session as `Failed` with its reason, releases its descriptors, and leaves the other sessions' screens and input working** (architecture section 14, decision 5); the model is `alacritty_terminal` 0.26.0, as P3 chose; **from P3: no cut falls inside a grapheme cluster; a snapshot larger than budget 5 is sent in pieces; the scroll region is kept per screen and a program that leaves the alternate screen with a region set draws the same in the model and the page; the second device-attributes reply carries Atlas's version; tab stops, palette changes, shift-out and the keyboard-flag stack are each restored by the snapshot or named in the slice as not restored** (P3's scratch program, kept outside the repository, is the starting point) | Opus, reviewed |
| **T3** terminals: ending | `session-terminals/src/ending/` | T1, A0 | on the six-program script, five are ended and the sixth is still running; the result carries how many ended and how many of the listed are still running, and has no value that means "none left"; a program that ignores `SIGTERM` is counted as still running; an exited root stays uncollected until End or dismiss, and its exit is noticed by a wait that does not collect it (the PTY library's own wait is never called); End answers as soon as no listed program is left, and no later than two seconds of the test's clock after its signal; ending forty sessions at once shares one such wait; **with the root exited and collected and its number given to a planted stranger that leads a group of that number (the listing is injected), nothing of the stranger's is signalled**; with the root exited and not collected, the listing is by group and terminal; each line of the exception's "Never" row is a test (pid 1 or less; Atlas; an ancestor of Atlas; another user's process; a changed start time, owner or parent); the crate names no `SIGKILL` | Opus, reviewed |
| **T4a** the session service | `src-tauri/crates/hosted-sessions/**`: the list, session ids, the topic's counter, the `KeeperLink` port and its message types, the `Grants`, `ProgramLookup` and settings ports, the Claude Code adapter with arguments only, the limit, the fact sheet's builder | N0, T1's types | all with fake ports and no window: with the switch off every session command answers `terminals-off` and nothing starts; a repository path never granted is refused; a worktree id Git does not list for that repository is refused; no session command's input holds a folder, and only `session_begin` holds the repository path; a start raises `HostedSessions` by one and the sheet built from that revision lists the session with its final row type; a process exit shows as `Ended` or `Failed` with no clock advanced; a start that fails at any step leaves the list as it was; the 41st start is refused with a named code (**budget 4**); the sheet names each repository's path once, cuts a branch at 120 bytes and a worktree's id at 64, and for 40 rows on the longest-names fixture is at most 32 KiB (**budget 11**); building it and every session command run no `git` process, by a counting runner (**budget 19**); two starts capture the shell's environment once, and a third after "read again" captures once more (**budget 21**); **the program lookup takes the captured shell's `PATH` as its inherited `PATH`: a fixture tool found only on that `PATH` is found, and with two candidates the first on that `PATH` wins**; a change that alters nothing a row draws raises no signal; the crate carries the family's lint file and a planted `std::process::Command` fails it; it does not depend on `session-terminals` | Opus, reviewed |
| **T4b** the shell and the terminal holder | `src-tauri/src/terminal_holder/**` (the in-process `KeeperLink`); `src-tauri/src/commands/sessions.rs`; `src-tauri/src/consent/**` (the settings file with one switch and a format number); the application menu with Atlas's own Quit item and the tray's Quit, in `app_shell/`; the quit question's topic and two commands; the shutdown path; the one-line-per-live-session file; the `verify` channel's lookup | C0, T1 to T3, T4a | the app's menu has every item of the default menu and Quit is Atlas's own with the same shortcut; with a session alive Quit raises the question and ends nothing until answered, a second Quit quits, and with none alive it quits at once; **closing the last window (its button or Cmd+W) with a session alive raises the same question and closes nothing until Quit, and with none alive closes as today; no hosted session is ended on the exit request, only after the question's Quit or on the final exit step**; Quit, the exit path and the update's restart each end every session by the rule, with one shared wait, and remove those sessions' lines; a `Lost` line from an earlier crash survives a clean quit until its row is dismissed, and a line whose repository is no longer granted is deleted at start without being shown; **the app started with a planted line file shows a `Lost` row for each line that names a granted repository and a listed worktree, and nothing for the others**; a truncated settings or line file starts the app with the switch off and no rows, and a file with a higher format number is not rewritten; with the switch off, or before the first start, the count of sockets and threads equals today's; the `verify` channel starts only the stand-in agent, found beside the executable in the build tree, and no path from the environment or an argument is used; a deep link or a second launch's arguments alone start, type into, end or approve nothing; **a planted session file for a hosted stand-in (its `.jsonl` and `agent-*.meta.json`, under a config home, naming the stand-in's worktree) is never opened by the fifth exception's reader, which skips every session whose root is a hosted session's root**; a marker printed by the stand-in, and one planted in the captured environment, are found in no signal, fact sheet, log or file under app data; the slug check passes, and fails when the marker is removed or when no entry names it; the app holds no listening port (the test lists the process's sockets and fails on a planted listener); for a session with no attachment 0 bytes are sent to the page; **budget 18**: a 4 MiB burst fed in 1 KiB reads, acknowledged after every sixteenth, crosses in at most 260 frames, none over 64 KiB, and one read with nothing unacknowledged crosses at once; **budget 1**: 40 silent sessions wake no thread of the holder in a minute of the test's clock; **budget 22**: 3 descriptors and 3 threads a session, none before the first start; **budget 23**: one window and one WebView with the question open; after two reloads each terminal holds one sink per window; only the app crate depends on `session-terminals`; one try in the real app records whether Dock Quit can be held | Opus, reviewed |
| **T4c** the mark on process rows | the process row's new field in `src-tauri/src/work_status/`; `tests/e2e/work-status-bridge.ts`; one selector line in `session-board.ts` and `SessionBoard.tsx` | T4b | a process that is, or sits under, a hosted session carries that session's id; an agent that is both a hosted session and a listed process is drawn once; every existing Workshop spec passes with the fake's new field absent and present | Sonnet |
| **W1** the page link | `src/shared/lib/core-link/**` (`call`, `open`, the fan-out, the fact-sheet store, the typed fake helper); `src/entities/hosted-session/**`; one new typed helper for browser specs, `tests/e2e/support/fake-commands.ts`, used by the new specs only (50 spec files install their own stand-in today and are not touched) | C0 | **budget 13**: one changed row among forty re-renders one row; one signal causes one refetch; a signal during a fetch causes exactly one more; a reply built from older numbers is dropped; **budget 1**: with 40 silent sessions and one minute on the test's clock, 0 calls and 0 signals; 0 timers of this feature outside the Terminal seat, and on it the 60-second age tick of `src/widgets/hosted-sessions-panel/`, which calls nothing and is gone while the seat or the window is hidden, and one 5-second one-shot that exists only while a row's move is pending; a planted `setInterval` in a new folder fails the timer count; a file of wrong calls and a file of wrong fakes fail `tsc` when any line compiles; 10,000 one-byte ordered writes reach the fake in order; `replyIsCurrent` lives here and the open-folder module imports it (that one import line is handed to the in-flight lead) | Sonnet, with one independent review: the store is the page's core primitive |
| **W2** the terminal widget | `src/widgets/hosted-session-terminal/**`; `src/features/session-typing/**`; two lines of `package.json`, handed to the lead | P2, W1, T2's fixtures | P2's checklist as tests wherever a test can hold it; the widget writes nothing back for any of the nine queries; T2's fixtures replayed through the headless page terminal with the width add-on match cell for cell, cursor column included; the click that gives focus sends no mouse report, opening sends nothing, and a file dropped on the terminal types nothing; the widget holds no `call` or `open` and imports no other widget; **budget 6**: the pane keeps one terminal object and reuses it, resetting it and writing the snapshot when another session is shown; after forty show-and-leave cycles the counts of terminal objects, DOM nodes under the pane and listeners equal those after the first; one open stream for the session on screen, 0 for any other, 0 streams and 0 frames drawn with the page hidden; frames are written as they arrive and acknowledged from the terminal's write callback; **budget 7**: its history is 1,000 lines; the terminal's sixteen colours and its selection are this spec's proposed `--workshop-term-*` values, measured again on `--color-elevated` and added with their `docs/DESIGN-SYSTEM.md` entry; **budgets 8 and 9**: the WebGL add-on is not in the lock file and the terminal library is absent from the initial chunk; one stated shortcut leaves the terminal from the keyboard; **no element of the widget or its host is positioned, sized or coloured from the terminal's content: the widget reports no cell, line or detected dialog to the page, and a fixture that draws a dialog box with box-drawing characters adds no page element and moves none**; **the terminal's link handler accepts `http` and `https` only and opens them through the app's existing external opener (`isExternalHttpUrl`) on a press; planted OSC 8 links with a `file:`, a custom-scheme and a `javascript:` address open nothing, on a press or not**; the page's memory with one terminal open is written down from the real WebView, beside P2's reading | Sonnet |
| **W3** the Workshop panel | new files: `src/widgets/hosted-sessions-panel/**`, `src/features/hosted-session-start/**`, `src/features/hosted-session-end/**`, edits to `messages/<locale>/hostedSessions.json` in four locales (created by P0), the shell's quit question (`src/app/providers/QuitQuestion.tsx`), a small shared function that sets the Changes screen's remembered repository. One block each in existing files: `WorkStatusPage.tsx` (the Terminal seat in the view switch, mount the panel as that seat with the terminal in it outside `WorkBuilding`, and fill the start-press slot), `src/shared/lib/preferences/work-status-preferences.ts` (the value `terminal`), one slot in `src/widgets/work-tracks/` that the page fills with the start press, so the two widgets import neither each other, `AppShell.tsx` (mount the question), `src/i18n/workbench-namespaces.ts` (the new namespace), `ChangeBriefingPage.tsx` (use the shared key) | T4c, W2, the accepted picture | the seat matches the accepted picture for state 9 at 1440 × 900 and 1040 × 720, and this spec's States table for every other state (a browser spec per state on the typed fake; `pnpm ui:look` captures attached to the pull request); **criterion 4's letters (a) to (j) each have a check, and a planted fourth ink, a second figure edge in the list, a warning-coloured word, a 30 px row, a middle dot and a bordered row each fail theirs**; **the Terminal seat is the view switch's first seat with the switch on and absent with it off, where a remembered `terminal` reads as `folder`; leaving the seat ends nothing; the seat stays while a hosted session lives after the switch is turned off**; **at window widths 1040, 1283, 1284, 1343, 1344 and 1440 the terminal is at least 80 columns, the list and column widths follow the Layout rule, and under 1284 opening the column hides the list with `side.hidList` and closing it brings the list back**; **the list is the four groups in their order, an empty one not drawn, with `group.free` while room is left; each of the five movement rules has a test (a row under the pointer keeps its place; a state shorter than 5 seconds moves nothing; a new wait moves at once; the open row stays; reduced motion is instant), and the 5-second one-shot exists only while a move is pending; the list gives way in the written order, judged on a change of row count or window size only**; the ⌘J chip on the Needs you label does what ⌘J does and shows on hover and on focus; an agent that stopped with an error is the first row of Needs you until it is opened, then stands in Ended; **no element is positioned from terminal content** (W2's fixture, inside the panel); the focus edge and the ⌘Esc hint follow the focus; the worktree picker and the empty seat's centre show only worktrees Git lists that have no hosted agent, and the picker opens the start dialog on Enter; **the list head holds the count and Start agent only, with no gear and no search; the app's Settings gains its tenth section, `terminal`, after Agents on macOS only (edits under `src/widgets/app-settings-menu/**`, with a catalogue entry for the switch so Settings search finds it), holding the switch with Turn on's question and Turn off; the empty seat's `seat.settings` opens Settings on that section, for which the open-settings request (`src/shared/lib/keyboard/surface-requests.ts`) carries a section; the turn-on question ends in `switch.whereOff`**; a lost session's pane shows `detail.lost` with Start an agent here and Dismiss; **the five fit rules (Layout) each have a geometry check at 1440 × 900 and 1040 × 720**; the end question's default is Keep running, taken by Return and Escape, and End is the danger button; **the seat's timers are the 60-second tick, the movement one-shot and Work status's existing load read, and no more (W1's count), and no headline, row order or ⌘J target changes when the tick fires**; the column's head, its foot and Details are built here, and each of its three sections is drawn only once its slice has landed (W3b); the start dialog shows its sentences and the optional name field in four locales, with the fourth sentence only in a development build; the switch's line turns hosted terminals on after its confirm and off again, and off refuses a start; a started stand-in shows a row with its name, or its branch when none was given, and, opened, its live screen with the branch in the pane head; "Open in Changes" opens Changes with that row's repository chosen; after End the column shows the detached-programs sentence, always, and the two counts; the quit question shows the number of agents and its two answers work; a `Lost` row shows its sentence and can be dismissed; Details has a press that copies it as text, and for a session whose terminal printed a planted marker, with one in its environment, the copied text holds neither, nor any commit subject or file name; each live row's one figure and the list's foot come from Work status's existing load reading, and with its switch off no figure is drawn and the foot says `foot.loadOff`; **a keyboard-only spec starts, opens, leaves and ends a session without a pointer**; **the next-waiting key opens the session with the longest wait whose headline is "Needs you", then the next, and says so when none waits** (problem, goal 1 criterion 15); **⌘J has its own listener, registered ahead of the page's other key handlers, and acts on ⌘ alone: Ctrl+J reaches the terminal as the agent's newline, and ⌘J works with focus in a text input and in the terminal; it is not routed through `useTypingShortcut`, which treats Ctrl as ⌘ and skips text inputs; the terminal is not mounted inside `WorkBuilding`, whose Escape handler ignores modifiers, so ⌘Esc and a lone Escape reach their own owners**; rows never move under the pointer; the header's waiting count includes hosted rows on "Needs you" and unopened failures in every view, and on the Terminal seat the header has no middle dot and no line under it; the quit question's default answer is Stay, taken by Return, and Quit is the danger button; with agents alive the update offer's body is `update.agentsThatEnd` in place of its usual body; a change to "Needs you" is announced once; the activity mark does not move under reduced motion; with the switch off every existing Workshop spec passes unchanged against `main`; no headline's message takes a parameter other than a count (a check over the four message files); the locale parity check passes for the new files; `pnpm ui:audit` passes; the panes use existing tokens only, and the working dot's two proposed motion tokens arrive with their `docs/DESIGN-SYSTEM.md` entry | Sonnet |
| **W3b** the column's sections | in `src/widgets/hosted-sessions-panel/`, the column's three sections; new `src/features/hosted-worktree-cleanup/**` and `src/features/hosted-program-stop/**`; the `side.*`, `trash.*` and `stop.*` strings | W3; F2, F1 and F3, one section each | states 52 to 59 match the States table at 1440 × 900 and 1040 × 720; criterion 4's (d) and (e) hold in the column; the Trash question's default is Keep and the stop question's is Keep running, each taken by Return and Escape; a keyboard-only spec reaches the stop icon and Move to Trash and answers both questions; the overlap line opens the other agent; a section whose reading failed says its `*Unread` line and the others stay; on a counting fake, a silent minute with forty sessions causes no changes or build-folder reading, and each reading happens only when the column opens, another agent is opened, that session's headline changes or a move ends; the page sends ids from a reading, never a path or a process number | Sonnet |
| **F2** lines per file, and overlap | the two line-count reads beside Work status's existing worktree read in `src-tauri/src/work_status/`; the comparison across hosted worktrees | T4a's session list; record `01b5d13d`; the fourteenth exception | on a fixture worktree the lines added and removed per file equal Git's own for the committed range and for the working tree; a binary file has no number; an untracked file is listed with none; a rename counts under its new name; two fixture worktrees that changed one path report that overlap in both, and none for different paths; other worktrees' paths are held as one-way hashes, and a planted file name of another worktree is in no payload except as the overlapping file the open one already lists; a counting runner sees one Git process at a time, two per reading, a reading of another worktree only after its headline changed, and none in a silent minute; over 2,000 paths no overlap is reported for that worktree; a marker planted in a changed file's text is in no payload | Opus |
| **F1** ports, programs, and Stop | in `src-tauri/src/work_status/load/`, the port field and the row per listening program; the stop command beside the session commands | T4c; record `01b5d13d`; the third and thirteenth exceptions' new rows | for a stand-in that listens on two TCP ports the reading returns those two numbers and no other; a connected socket, a UDP socket and a Unix socket return nothing; a process outside every hosted session returns no port; no address, peer or path is in any payload; the read spawns no program and opens no file; a listening program is one row with its memory and CPU and the rest are grouped by the existing kinds; the sample asks for a socket list only for processes under a hosted session, and for none while the seat is hidden or the load switch is off; Stop takes a row id from that reading, runs T3's identity check and sends one `SIGTERM`; a changed start time, owner or parent sends none; it answers within two seconds of the test's clock with whether the program still runs | Opus, reviewed |
| **F3** build folders and the Trash | a build-folder module in `src-tauri/src/work_status/` (the listing, the size walk, the move) | record `01b5d13d`; the fourteenth exception | on criterion 5's fixture, `build/` is listed with its size and moved, and can be put back byte for byte from a temporary Trash; each of these is a test and is neither listed nor moved: a symlink named `build`, a file named `dist`, `node_modules`, a tracked `build/`, an ignored folder whose name is not on the list, a folder outside the worktree, a path sent by the page; a counting opener sees no file opened by the walk; the walk stops at 300,000 entries and says "at least"; a walk is stopped when another agent is opened; a folder swapped for a symlink after the listing is not moved and the result counts it; nothing in the module can delete (a lint on the removal calls); one log line per move with a count and bytes and no path; the worktree must be a hosted session's, listed by Git for a granted repository | Opus, reviewed |

### Step 2: rows that say why

| Slice | Owns | Needs | Done when (each can fail) | Builder |
|---|---|---|---|---|
| **N1** the fold | `session-progress/src/fold/`, `session-progress/src/keys/` | N0 | traces, each a test: **a session that has only started says "Ready. Waiting for your first prompt"**; **Escape while working with no dialog open says "Key pressed. No word since", and a tool finishing after it says "Working"**; **a question of three keys says "Waiting for your answer" after the first and the second key and "Working" on its closing word; dismissed with Escape, it leaves at once and the row says a key was pressed**; **a helper whose finish word never comes holds "Working" until the idle notice, which sets the count to zero and applies the remembered reply**; **the tool's own denial and its request give "Working" in either order, and a denial that arrives after the reply's finish gives "Replied"**; an approval then any tool finishing still says "Waiting for your approval"; **an approval raised by a word, then a finished reply, still says "Waiting for your approval"** (the real turn's case); an approval then a key says "Key pressed. No word since", and a tool finishing after it says "Working"; pointer movement, a focus report, an arrow and a paste containing "1" release nothing; two approvals and one key remove both and set `key_unheard`; a closing word after the reply's finish does not say "Working"; a reply that finishes while a helper lives, and that helper's finish, give "Replied" in either order; a permission notice while a question is open raises nothing; **a permission notice that arrives after the answer raises `Approval` from a notice, and the next finished reply or prompt releases it**; a finished reply with no helper alive says "Replied. Waiting for your next prompt", and with a helper alive says "Working"; a helper's finish that was never started leaves the count at zero; a failed reply of the sign-in kind outranks an open approval; `/clear` never shows "Ended"; a word with no row is ignored; **in every script each adjacent pair of words is swapped and the headline after the pair compared; the pairs allowed to differ are a committed list, each with its reason, that starts with three kinds: a session start and a turn beginning; a request and its own closing word; the permission notice and a closing word**; the reserve word table (7.6) is a second fixture and passes the same scripts with its own expected headlines; a word table generated at random folds without a panic and obeys its own rows; **the order of words of the real turn (section 12) gives the headline written beside each step**; against every script of the stand-in agent, the headline equals the script's truth except in the three committed differences; random bytes into the key parser never panic | Opus, reviewed (parsing code) |
| **N2** the helper, the notice socket, the hooks, and the glue | `src-tauri/crates/notice-helper/**`; `session-terminals/src/notices/`; the adapter's hook entries and word table in `hosted-sessions`; in `terminal_holder/`, the path from a word or a key to the fold and from a changed status to the sheet; a script that builds the helper beside the development app, the way `mcp:build-binary` does for the tool server, with its row in `docs/DEVELOPMENT-CHECKS.md` | T4b, N1, A0 | a helper path with a space and a quote works; a wrong token moves nothing; a connection that says nothing is closed (the test's clock); random input causes no panic; an over-long or misspelt word is dropped; a 1 MiB hook input does not block the stand-in (the helper drains it unread); the helper's dependency closure is the standard library; the socket file has a new name for each run and files left by an earlier run are removed at start; the adapter's hook entries are a golden file that names the tool version it was last checked on, in which the approval entry excludes the question tool and the plan tool and the helper-finished entry needs a non-empty helper type; **a test in the page's test runner applies the reference's matcher rule, with JavaScript's own regular expressions, to that file and a list of tool names (the question tool, the plan tool, a shell tool, a tool-server tool, an empty name) and fails unless exactly one approval entry fires for each and the helper-finished entry does not fire for the empty one**; the reserve table's entries are a second golden file with no matcher on the approval, tool-finished and helper-finished entries; a word the table has no row for changes nothing; the word table reaches the fold as data: a test table that maps an invented word to a reason is obeyed with no code change; **in Rust, with no window: a word sent to the socket changes the sheet's headline with no clock advanced**; **budget 14**: one word causes at most one signal, and none when the headline, the helper count and the life are unchanged; **the heard list: each folded word, key event and exit is appended with the headline after it; at most 256 entries a session and none older than 61 minutes of the test's clock, the headline before the oldest kept; forty full lists hold at most 240 KiB by the counting allocator; one command returns one session's list; the list is in no signal, fact sheet, log or file, and a planted marker never reaches it**; the sheet's row carries the time its wait began and the time of its last word, and budget 11's 32 KiB still holds; with a long home path the socket is in the per-user temporary folder or the rows say Atlas hears nothing | Opus, reviewed |
| **N3** the rows | the panel's rows, Details' sentence and hour strip, and the heard foot under the terminal; the reason strings in the four `hostedSessions.json` files; the notification settings beside the switch in the settings file Consent owns; `tauri-plugin-notification` (2.8.1, Apache-2.0 OR MIT), handed to the lead | N2 | 40 stand-in agents, each on a different script: every row's headline equals its script's expected headline at every step; a stand-in that asks a question shows "Waiting for your answer"; no clock is advanced in any of these tests; one changed row redraws one row; the column's Details shows evidence, helper agents, words ignored and the environment source, and the headline shows none of them; Details' sentence is the reason's `notify.*` body for "Needs you", `detail.helpers` while helpers work and `lead.keyUnheard` after a key; **the hour strip's minutes per state equal each script's timeline to the minute, and `side.hourSentence` names them; the heard foot shows the two newest, consecutive repeats merged; both are read for the selected session only, on open, on a selection change and on that session's own signal, and 39 silent sessions cause no read**; **notifications are off until the person turns them on in the Terminal section of Settings, and the system's permission is asked only then; with them on, a system notification is raised once when a row enters "Needs you", naming the reason, and never for a finished turn, a helper or a request the tool approved by itself unless finished turns, a second setting, are also on; over the 40 scripts no wait raises two; an agent that stops with an error raises one, `notify.titleFailed`** (goal 1 criterion 16); a body holds only the branch and the reason's fixed sentence, never vault text or agent output (a planted marker in both is absent); a click focuses Atlas and opens that session's terminal and sends nothing to it; permission not yet asked and permission denied each show their line in the panel | Sonnet |

### Step 3: onto a beta

| Slice | Owns | Done when (each can fail) | Builder |
|---|---|---|---|
| **R1** packaging | `tauri.conf.json` (the helper as a bundled program), packaging scripts, `Info.plist`, the notice builder's sentence, the update offer's line; `docs/DEVELOPMENT-CHECKS.md`, `docs/features/work-status.md` | the bundled helper shows the hardened-runtime flag and no entitlements; `pnpm licenses:check` and `pnpm notice:build` pass, and the notice no longer says its Rust list covers two programs only; with a live hosted session the update offer names how many agents will end, and installing ends them by the rule first; the updater's configuration names its public key and an unsigned manifest installs nothing (the updater's door gets its test); a Linux and a Windows build compile without the terminal crates and Workshop shows the one line; the pull request states the app's size before and after | Sonnet; Opus for the release workflow |
| **R2** the walk on a beta | a checklist in the pull request | on one release-signed beta: **first, which word table ships: one approval of a shell command must raise `approval-asked` and one question only `question-asked`, or the reserve table is switched in**; the agent tool's version, written into the adapter's golden file; a start in a trusted worktree; a start in a new worktree (is trust asked again? the row says "no word yet"); Korean typing; an approval, a denial, a question, a plan, each with its row; an approval answered within two seconds (does the notice still come?); an approval and a denial inside a helper; an interrupt while a helper runs (does its finish word come?) and whether the idle notice is ever seen; a failed reply and the idle notice if they occur; "Open in Changes"; End, with the two counts; Quit with agents alive (the question), Cmd+Q twice, the last window's close button, Dock Quit; a forced quit, then the rows at the next start; an update with a live session; an agent's first touch of Documents shows a prompt that names Atlas with honest text; forty stand-in agents printing while the map is used; one VoiceOver pass over the list and a terminal; how many times agents were lost, and how; **how many times a row's headline was wrong, and which**; how often the owner scanned the list instead of using the next-waiting key; how many notifications were raised, and how many were not wanted; a build folder moved to the Trash and put back with Finder's Put Back; a server stopped from its row; the ports the column shows against the Mac's own listing; how much a day of hosted sessions leaves in the temporary folder; the built seat beside the accepted picture, with what the owner would change first; whether the owner found Turn off and turned notifications on without being told where they are. Then the switch's default may turn on | owner and the lead |

### Exception rows for the owner to write

`.claude/rules/surface-exceptions.md` is the owner's file. These are the rows F1, F2, F3 and W3
need there before they land (records `01b5d13d` and `96633169`); until they are written, those
slices do not merge.

- **The third exception** (the person's own agent processes). Read, added: "for a process under a
  hosted session, with the load sample, the port number of each of its TCP sockets in the listening
  state, from the process's socket list; never an address, a peer, a path or another descriptor".
  Returned to the page, added: "for a hosted session, one row per listening program with its ports,
  kind, memory and CPU". Never read: "open files" becomes "open files, other than the listening
  ports above". Record, added: `01b5d13d`.
- **The thirteenth exception** (`hosted-agent-terminal`). Signal, added: "on the person's Stop of
  one listed program under the open session, after one question: `SIGTERM` to that program after
  the same check". Kept, added: "in memory only: an optional name of at most 20 characters typed
  at start; the names and times of the last hour's words, at most 256 a session". Record, added:
  `d966966e`, `96633169`, `01b5d13d`.
- **A fourteenth exception**, `hosted-worktree-facts`, for Workshop's Terminal seat only:

| | |
|---|---|
| Run | in a hosted session's worktree, through `runner.rs`: `git diff --numstat` twice (merge base to HEAD; HEAD to the working tree) and one listing of ignored folders (`git ls-files --others --ignored --exclude-standard --directory`) |
| Read | per changed path: its name, lines added and lines removed; for the other hosted worktrees, one-way hashes of their changed paths; for each ignored real folder whose name is on the spec's closed list, its size by a walk that stats entries and opens none, at most 300,000 entries |
| When | while the Terminal seat is visible: when the column opens, another agent is opened, that session's headline changes, or a move to the Trash ends; never on a timer; one Git process and one walk at a time |
| Write | on the person's Move to Trash, after one question: each listed folder that is still a real folder, still ignored by Git and still on the list goes to the macOS Trash by the system's own call; a log line first with a count and bytes, no path |
| Returned to the page | the open worktree's changed file names with their counts; which of them another hosted worktree also changed, with that session's id; build folder paths inside the worktree with sizes; ids for the two acts |
| Never | a file's text; a delete; a symlink, a file, a dependency folder, `.git`, anything Git tracks or anything outside the worktree moved; a path or a process number taken from the page; a worktree without a hosted session; the network |
| Platforms | macOS |
| Gate | `docs/specs/2026-12-01-workshop-terminals.md`, criteria 5 and 7 |
| Record | `01b5d13d` |

Another folder name, another act or a reading on a timer needs a new decision record.

## Later

1. **Two to four panes side by side** (slice W4, goal 1 criterion 18): right after W3 in the
   slice plan, once P2's four-pane memory reading is in; the layout keeps the room. Its first form
   may be one preview of the next waiting terminal in the column's place, at the terminal's real
   width or not at all: next if the walk shows the person reading the next question while answering.
2. **What the walk of the built seat names** (the owner's "improve after"): next as soon as the
   owner has used the seat for a day; each change is a Revisions line here.
3. **Changes on one worktree, then the review step** (C1 and its spec), with a changed file's row
   opening that file: what only Atlas does; next after the beta by decision.
4. **Agents survive quit** (step 4): next if the walk finds lost agents the larger annoyance.
5. **A session's temp folder in Clean up**: next if R2 measures more than 1 GB left in the
   temporary folder by a day of hosted sessions.
6. **Dependency folders and worktrees without an agent in Clean up**: next if the walk shows the
   person still freeing disk in Finder.
7. **The Terminal seat's header in By folder and By session**: next when the owner has seen the
   two headers side by side on the beta.
8. **A pointer to the Terminal section** (from Settings' Notifications section, or one line on the
   seat): next if the walk shows the owner not finding Turn off or never turning notifications on.
9. **The Codex adapter**: when the owner runs Codex agents in Atlas.
10. **A new worktree on a press**: when starting work, not answering it, becomes the friction.
11. **Answering from the row**: when the walk shows terminals opened only to press 1.
12. **An agent may ask for a session**: when forty presses are the friction (problem 1.13).
13. **Force end**: when a program is seen to outlive the closing terminal and `SIGTERM`.

## Owner question

None. The one open question, whether Terminal settings move from the list head's gear into the
app's Settings, was delegated by the owner to the lead and decided on 2026-12-02: yes (record
`634c89c3`; Fixed numbers, Settings). The reasons: the settings are set once, so they take no room
beside the agents; two gears on one screen make a person ask which one; Turn off ends a mode, so
one step further away guards against a slip; and Settings (⌘,) is where a person already looks. To
reverse it: one Revisions line brings a line or a press back to the seat, and the section stays.

Everything else is decided, each reversed by a Revisions line. From before: the keys (⌘J, ⌘Esc);
the Korean, Japanese and Chinese copy living in `messages/<locale>/hostedSessions.json`; End asks
once; wait ages tick once a minute on the Terminal seat only; the heard list lives in memory,
capped. Decided with the accepted picture: its inks, tones and amber are the existing tokens, one
step brighter than drawn, because text of 11 px may not go under tertiary
(`docs/DESIGN-SYSTEM.md:121`); an agent that stopped with an error is reached by ⌘J and raises one
notification, because the header may not count what the key and the notification leave out; a row
changes group after its state held 5 seconds, a new wait at once, so a row never hops twice in a
breath; Stop and Move to Trash each ask once, because neither can be undone from the seat; the
session temp folder row is not built; the overlap line's Korean avoids a particle that changes with
the name. The exception rows these need are the owner's to write, drafted under Slices.

## Revisions

- 2026-12-01: first draft.
- 2026-12-01: after the review: "Needs you" provenance corrected to `5823523986` and `3c4a233df4`;
  notifications are opt-in, with two settings, two macOS states and criterion 16; the fifth
  exception skips hosted sessions; program lookup uses the captured shell's `PATH`; links open only
  as `http` or `https`; `consent.files` says what macOS lets the agent open; `error.toolNotOnPath`
  and `detail.copied` no longer promise more than they do; criterion 5's clause restored; W4 moved
  under Later. From D1's pictures: the update offer's body is replaced, not added to; copy for the
  pane, the detail's six labels and the notification settings; the layout, waiting count, quit
  default and row order decided; leftover programs after End are counted while the board is out of
  view; ⌘J's listener; the terminal palette left to W2.
- 2026-12-02: direction A replaces D1's layout, approved by the owner after D1's pictures were
  turned down; the designer's final pictures of every state, ko and en at 1440 × 900 and
  1040 × 720, are the screens W3 matches and the source of the copy. Four D1 decisions are
  reversed: the row detail is a closable column beside the terminal, not a centred dialog (states
  29, 30); the board is never hidden behind a terminal, because the terminal is a seat of its own
  in the view switch (`seat.terminal`), absent with the switch off, where Workshop opens on By
  folder as today (flow 1, 2; state 1); the list gains a pressable card for ⌘J while the header's
  waiting count stays in every view; the start press moves to the list head as **Start agent** with
  a worktree picker, and the empty seat lists those worktrees in its centre (flow 3; states 3,
  43), while rooms keep **Start an agent here**. Placed by the lead: Turn off and the notification
  settings live in one popover from a gear in the list's foot (states 3, 38 to 40); the list head
  has no search; a lost session's pane shows `detail.lost` (now pointing to the By folder view)
  with Start an agent here and Dismiss (state 23). Also: the narrow state is drawn at 1440 with the
  column closed and at the app's smallest window, 1040 × 720, where the column hides the list
  (states 36, 44); End asks once (flow 12; state 42); the ended group (state 45); five fit rules
  (Layout, W3, criterion 4); nothing is drawn over terminal content (W2, W3, criterion 7); wait ages
  use one shared 60-second tick on the Terminal seat only (W1's budget 1 amended; criterion 3
  holds, since no headline reads the tick); a per-session heard list in memory, at most 256 entries
  and an hour, draws the column's hour strip and the heard line (N2, N3), and the exception
  `hosted-agent-terminal` must name it in its Kept row before N2 lands (that line in
  `.claude/rules/surface-exceptions.md` is the owner's to write); per-row activity bars are out of
  scope; two headlines put the act or fact first ("Look at its terminal. No word yet", "Key
  pressed. No word since"), here and in the architecture's and slice plan's quotes; helpers are
  "helper agents" everywhere and `detail.helpers` is fixed in Korean; `pane.hideThisTerminal` is
  removed; new keys were renamed where the count-only check against the studied projects found the
  name (`seat`, `hostedList`, `waitCard`, `clock`, `startPicker`, `pane.backToRows`,
  `side.heardWhen`, `side.nothingChanged`, `side.beganAt`, `end.question`, `end.stops`,
  `end.keeps`); `docs/DESIGN-SYSTEM.md`'s terminal-dock Don't is re-scoped to name this seat as
  the one allowed terminal surface. Record:
  `docs/records/decisions/2026-12-02-workshop-terminal-seat-d966966e-e400-43fa-aa21-8d51cbbad18f.md`.
- 2026-12-02 (later): the owner accepted one redraw of direction A to build first and improve
  after, and this spec now describes that picture. The list is four groups in the order the person
  acts (Needs you, Working, Resting, Ended) with movement rules, in place of start order; the card
  is gone and its count and ⌘J chip are the first group's label (`waitCard.*` removed, `group.*`
  added); an agent that stopped with an error sits on top of Needs you until opened (state 51).
  Rows have one trailing figure, memory; rank is told by three inks from existing tokens; the
  warning colour is on waiting dots and the header's count only. The column is three sections,
  Running, Clean up and What changed, with Details behind its foot, where the reason sentence, the
  hour strip, End and Dismiss now live (states 30, 52 to 59); two acts are new, Move to Trash and
  Stop, with new readings for ports, lines per file, overlap between agents and build folder sizes
  (records `96633169`, `01b5d13d`; slices F1 to F3 and W3b; the exception rows drafted under
  Slices). Each pane ends in one 32 px foot; the gear moves from the list's foot to its head; an
  optional name of 20 characters is typed at start. Copy: a reason's headline is the plain
  sentence ("Waiting for your approval", also quoted so in the architecture and the slice plan); a
  failure reads "Stopped with an error" in every string; `pane.size` is two strings and
  `startPicker.title` has a colon, so no string holds a middle dot; `clock.waitHours`,
  `notify.titleFailed`, `notify.failed`, `start.name`, `foot.*`, `trash.*`, `stop.*` and the
  column's `side.*` strings are new; `panel.macMemoryFree`, `hostedList.order`, `hostedList.ended`,
  `side.commits`, `side.files`, their glosses and `side.sameAsBase` are removed. Criterion 4 is now
  the picture's rules as measurements; 5, 7 and 8 gain the acts, the readings and the new order.
  States keep their numbers; 51 to 62 are added. Sessions in two repositories are no longer
  grouped by repository (state 49). Not built from the picture: the session temp folder row, and
  the list head without a gear (the owner's question).
- 2026-12-02 (settings): decided by the lead, to whom the owner delegated the question (record
  `634c89c3`): the list head's gear and its popover are gone, and the switch (Turn on, Turn off,
  its note) and the two notification settings live in a new Terminal section of the app's
  Settings, on macOS only (Fixed numbers, Settings; flow 2, 3, 6 and the new 19; states 2, 3, 38
  to 40 and 50 reworded, 63 added; criterion 1 and 4 (j); W3). `hostedList.settings` becomes
  `seat.settings`, a text press on the empty seat that opens that section; `switch.label`,
  `switch.whereOff` and the two `nav.settingsMenu.*` strings are new. Criterion 16's "in the
  panel" is read as that section; the architecture's sentence follows. The line and **Turn on**
  above By folder are unchanged.
- 2026-12-09: amended by `docs/specs/2026-12-09-workshop-tower.md`: the view switch leaves, so the
  Terminal seat becomes the tower's Agent space (hosted sessions are tower rows, the pane its
  centre, the column its right column) and F1's ports are read for every listed session. Slice
  TW-15 writes the changes to W3, W3b, F1 and criterion 4 here (record `80f8a6cb`).
- 2026-12-10: Workshop's exceptions moved to `.claude/rules/surface-exceptions-workshop.md`: the
  third and fifth exceptions this spec cites in 1.2 and its exception rows, and the
  `hosted-agent-terminal` marker, now live there.
- 2026-12-15: the `hostedSessions` catalogue entries (`messages/<locale>/hostedSessions.json`) were
  removed because nothing read them; re-add them with the screen that reads them. The English stays
  in this spec's copy tables; Korean, Japanese and Chinese are in Git at `2e3d503d9a`.
- 2026-12-22: the core architecture and slice plan this cites are superseded by `docs/architecture/README.md` and `docs/architecture/migration.md`.
- 2026-12-24: [Start work](2026-12-24-start-work.md) replaces the first version (steps 1 to 3): the seat
  is the Work screen in Monitor's place, a new worktree and a plain shell come in, and the hook words, switch and column go.
- 2027-01-02: step 4, agents that survive a quit, is built (`fbaf429f`), as a holder that exists only while Atlas is closed;
  how it works is the thirteenth exception's row "While Atlas is closed".
