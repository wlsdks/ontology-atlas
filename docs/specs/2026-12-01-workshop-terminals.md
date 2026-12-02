---
title: "Workshop terminals: your agents in terminals inside Atlas"
doc_type: spec
status: draft
area: agents
date: 2026-12-01
decisions: [d3de3e43-1ee3-4763-a13a-ce0a9a784408, d966966e-e400-43fa-aa21-8d51cbbad18f]
---

# Workshop terminals: your agents in terminals inside Atlas

**In one minute.** Today you run your coding agents in some other terminal and come back to Atlas
to see which one needs you. This spec makes Workshop the place where they run.

- **What you do.** In Workshop, let Atlas start agents on this computer, once. Workshop's view
  switch then has a first seat, **Terminal**, beside By folder and By session. There, press **Start
  agent** and pick a worktree Git lists for a repository you gave Atlas (or press **Start an agent
  here** beside it, or on its room in By folder). Atlas starts your own Claude Code in a real terminal in
  that worktree, with your shell's settings. The terminal sits in the middle of the screen, and you
  type to it there, exactly as in your own terminal, Korean included.
- **What a row tells you.** Each agent has a row with its branch and one line that says what it is
  doing or why it waits ("Needs you: approval", "Ready. Waiting for your first prompt"), and how long
  it has waited. When Atlas cannot tell, the row says so ("Key pressed. No word since"). One
  key, or the card at the top of the list, jumps to the next agent that needs you, the longest wait
  first. A column beside the terminal says why in a full sentence and what the agent changed.
- **What it gives up on purpose.** Agents end when Atlas quits. Atlas asks once before its own Quit
  ends them, and after a crash or a rebuild each row says "Ended when Atlas stopped". Keeping agents
  alive across a quit is the next step, not this one.
- **What is kept.** Nothing anyone says in a terminal. On disk there is one line per running agent
  (which worktree, which tool, when it started), so a row can tell you what happened after a crash.
  In memory only, for the last hour, the names and times of the signals Atlas heard, which draw
  the column's hour strip and the line under the terminal.
- **Order.** This is slice P0 of the [slice plan](./2026-12-01-atlas-core-slices.md). It answers
  goal 1 of the [problem definition](./2026-12-01-atlas-core-problem.md); how it is built is the
  [architecture](./2026-12-01-atlas-core-architecture.md), sections 3.7 and 7. Decision record 1
  (`d3de3e43`) and the written exception `hosted-agent-terminal` land with it. The screens are
  drawn as pictures first and built only after the owner approves them: D1's layout was turned
  down, and the second drawing, direction A, was approved on 2026-12-02.

Words used below, from the architecture's section 0. **Hosted session**: one agent program in a
terminal Atlas started. **Outside session**: one Atlas did not start (today's Workshop rows).
**Word**: one fixed token an agent tool's hook sends, such as `approval-asked`; the only thing Atlas
reads from a hook. **Status**: what a hosted session tells the person on its row. **Headline**: the
one line a row shows, chosen from a closed list. **Terminal holder**: the part of the app that holds
the terminals. **Switch**: the on-or-off setting that lets Atlas start agents on this computer. **Line
file**: the one small file under app data that lists each live hosted session.

## What only Atlas does

Other tools already run many agents in terminals across worktrees (problem definition, section 1).
A Workshop that only matches them gives a person who already uses one no reason to move. The
problem definition names four things only Atlas does; each slice must carry at least one.

| | What only Atlas does | In this first version |
|---|---|---|
| 1 | **Review in the product's own terms**: from an agent, one press reaches what it changed, with the concepts, decisions and wiki pages it touches | **The first half.** One press, **Open in Changes**, opens the Changes screen for that repository, and the row names the branch. The map's terms come with the review step after the beta (criterion 19) |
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
to its state and copy keys. Those pictures are the screens W3 matches; they are attached to the
pull request, never committed.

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

## Patterns that already worked

| Pattern | Mechanism, and why it worked | How it fails | What Atlas borrows | What is new here |
|---|---|---|---|---|
| Clinical alarm management (The Joint Commission, Sentinel Event Alert 50, 2013, on alarm fatigue) | alarms are ranked, and only conditions that need a person raise one; fewer, truer alarms are answered | too many non-actionable alarms, and staff silence them all; the alert names this as the cause of missed real alarms | a wait raises one notification, only when a row enters "Needs you", naming the reason; nothing for a finished turn unless asked (step 2) | the reason comes from a closed list folded from the agent tool's own hooks, and "cannot tell" is its own visible state instead of a guess |
| "Next unread" in mail readers (mutt's `next-unread` function, its manual; the `j`/`k` keys of web mail) | one key goes to the next item that needs reading, in a fixed order, so a queue is worked without scanning | an order the person cannot predict, or a key that skips items | one key goes to the session with the longest wait whose headline is "Needs you", then the next | the queue is live: a wait that ends while the person is elsewhere leaves it, and the key says so when none waits |
| Terminal apps that ask before quitting with processes running (macOS Terminal's "terminate running processes" prompt; ASSUMED from use, not from a cited document) | the quit is held once, naming what will be lost | asked so often that people click through it; asked when nothing runs | Atlas's own Quit and the last window's close ask once, naming how many agents end, and never when none runs | a second Quit while the question is open quits, so a hung page cannot hold the person in; after a stop nobody could ask about, the rows say so |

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

### The first version, and what it gives up on purpose

From the architecture, 7.1:

| The first version does | It does not, yet |
|---|---|
| start the person's agent tool in a real terminal, in an existing worktree, on a press | create a worktree |
| show the live terminal and carry what the person types | pass a first prompt, or compose any input |
| say on each row whether the agent needs the person and why | let the person answer from the row; the terminal is where they answer |
| name the branch on the row and open Changes for that repository in one press | open Changes on one worktree; show a diff inside Workshop; merge or clean a worktree |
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
  briefs that repository by period, as it does today; it does not open on the worktree. The row
  names the branch so the person knows what to look for.
- **Layout (direction A, approved 2026-12-02; it replaces the layout decided with D1's pictures).**
  - *A seat, not a hidden board.* With the switch on, Workshop's view switch gains a first seat,
    **Terminal** (`seat.terminal`), before By folder and By session; the remembered choice gains the
    value `terminal`. With the switch off the seat is absent, a remembered `terminal` reads as
    `folder`, and Workshop opens on By folder exactly as today. There is no "hide terminal" press:
    the board is one press away in By folder, and leaving the seat leaves every agent running.
  - *Three regions.* Left, the agent list (`hostedList.count`, `hostedList.order`): one row per
    agent in start order, never moving under the pointer; each row is state mark, branch, then the
    headline, and a right slot that holds a time only (the wait's age, `clock.waitMinutes`, for
    "Needs you"; the last word's age, or the start's before any word, for no-word, key-pressed and
    idle rows; nothing for working rows; `end.dismiss` for ended, failed and lost rows). A working
    row with helpers reads `headline.working` · `helpers.count`. Ended, failed and lost rows sit once
    in a group at the list's foot (`hostedList.ended`, `hostedList.clearEnded`). At the list's top
    one pressable card does what ⌘J does (`waitCard.count`, `waitCard.order`, ⌘J; `waitCard.word`,
    the next branch, its age, `waitCard.more`). The list head holds **Start agent**
    (`hostedList.start`) and no search; the foot holds `panel.macMemoryFree` and a gear,
    `hostedList.settings`, that opens one popover with `switch.on`, **Turn off**, `switch.offNote`
    and the notification settings. Centre, the focus: the real terminal of the selected agent, under
    a pane head (state mark, branch, headline, wait age, `pane.size` while there is room,
    `changes.open`, the column toggle `pane.columnOpen` / `pane.columnClose`) and over one line,
    `heard.label`, of the newest things Atlas heard with clock times, and ⌘Esc with
    `pane.backToRows`. Right, the closable column `side.title`, which replaces D1's centred detail
    dialog (state 30).
  - *Nothing over the terminal.* No Atlas colour, mark, box or element is drawn over terminal
    content or positioned from it; an agent's own dialog is terminal output on the cell grid, in the
    terminal's palette. A terminal with fewer rows of output than its height draws from the top.
  - *Widths.* The terminal is never narrower than 636 px (80 columns). The list is 312 px and the
    column 333 px; both are open beside the terminal from a 1,344 px window; from 1,284 to 1,343 px
    the list is 252 px; under 1,284 px opening the column hides the list and the column says so
    first (`side.hidList`), and closing it brings the list back. At 1440 × 900 the column starts
    closed only when the person closed it; at 1040 × 720 it starts closed. Rows are two lines
    (56 px) and turn one line (31 px, `headlineShort.*` then the age) when the live rows at 56 px
    exceed the list's height, judged on a change of row count or window size only, never while the
    pointer is in the list. Waits scrolled out of view are counted by a bar above or below the rows
    (`waitCard.above`, `waitCard.below`); pressing one scrolls to the nearest waiting row and
    selects nothing. With sessions in more than one repository, rows are grouped under each
    repository's name, start order inside.
  - *Fitting.* Five rules decide what gives way when room runs short, in this order: the pane head
    drops `pane.size` before anything else; the heard line keeps as many of the newest items as fit
    and drops the oldest whole; a short column folds its two lists to their headings, then drops
    the hour strip, and always keeps its sentence; the card drops `waitCard.more` before it cuts
    the branch; a terminal with fewer rows than its height draws from the top.
  - *Where the keys go.* Terminal focused: the pane head's lower edge is `--color-indigo-accent`
    and the heard line shows ⌘Esc with `pane.backToRows`. List focused: the row carries the focus
    ring and the edge is `--color-divider`. The change takes `--motion-fast`, instant under reduced
    motion.
  - *Kept from D1.* The header's waiting count includes hosted rows on "Needs you", so the person
    sees one number in every view; By folder and By session have no card. The board's rooms keep
    **Start an agent here** through a slot `src/widgets/work-tracks/` offers and the Workshop page
    fills. The terminal's 16-colour palette has no token today; W2 chooses it from existing tokens,
    or adds a token with its `docs/DESIGN-SYSTEM.md` entry.
- **Ages, and the one tick.** A row, the card and the pane head show a wait's age
  (`clock.waitMinutes`) and a last word's age (`clock.minutesBack`, `clock.hoursBack`,
  `clock.yesterday`, and Work status's existing `monitor.justNow`), from two times each session's
  sheet row carries: when its wait began and when its last word arrived. One shared 60-second
  tick, alive only while the Terminal seat is on screen and the window visible, redraws those
  texts; it calls nothing, raises nothing, and no headline, row order or ⌘J target reads it, so
  criterion 3's "no timer" holds for every headline. Everything else stays signal-driven. Outside
  the Terminal seat the page holds no timer.
- **What Atlas heard, in memory only.** For each live session the terminal holder keeps a list of
  what it folded: the time and fixed name of each word, key event and process exit, with the
  headline after it. **At most 256 entries a session, none older than 61 minutes** (the oldest
  leaves first), and the headline in force before the oldest entry, so the last hour can be drawn;
  about 6 KiB a session and 240 KiB for forty. It is never on disk, in a signal, in the fact
  sheet, in a log or in copied text beyond what the column shows, and it holds no conversation
  content: only names from the word table's closed list. It goes when the session's row is
  dismissed or Atlas quits. The page reads it for the selected session only, when the column opens,
  the selection changes, or that session's own signal arrives. It draws the column's hour strip
  (`side.hour`, `side.now`; minutes per state described by `side.hourSentence` from `hour.*`, no
  legend) and the heard line (`heard.*`, consecutive repeats merged as "×N").
- **The column, top to bottom.** `side.hidList` when it hid the list; the plain reason sentence
  (for a "Needs you" reason its `notify.<reason>` body, `lead.several` for two or more;
  `detail.helpers` while helpers work; otherwise the `lead.*` sentence of the headline:
  `lead.working`, `lead.readyFirst`, `lead.running`, `lead.keyUnheard`, `lead.noWordYet`,
  `lead.failed`, `lead.lost`, or `notify.replied`) and `side.heardWhen`; `consent.talkNotRead`;
  the hour strip and its sentence; `side.commits` with `side.commitsGloss` and the newest subjects
  (`side.more` for the rest), `side.files` with `side.filesGloss` and the last-changed files, or
  `side.nothingChanged`; the folder and `side.beganAt`; the closed disclosure
  `pane.openRowDetail` (the six `rowDetailLabel.*` fields, `start.folder` with the exact folder,
  `detail.environment*`, `detail.linesDropped` or `detail.screenCleared`); `detail.copy` at the left
  and **End** alone at the right. Commits and files come from Work status's existing worktree read,
  run when the column opens, the selection changes, or the session's headline changes; never from a
  hosted-session command (budget 19 holds).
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
   development build), and **Turn on** / **Cancel**. Turn on writes the one switch value, the view
   switch gains the **Terminal** seat (`seat.terminal`) first, and Workshop shows it. From then on
   `switch.on`, **Turn off** and `switch.offNote` live in the popover the list foot's gear
   (`hostedList.settings`) opens.
3. When the person opens the Terminal seat with no session, the centre lists the worktrees Git
   lists that have no hosted agent, per repository (`startPicker.title`), each with
   `startPicker.newestCommit` (or `startPicker.mainFolder`) and **Start an agent here**
   (`start.button`), and the list says `panel.empty`. When the person presses **Start agent** in the
   list head, Atlas opens the same worktrees as one popover under it, the first row focused, with
   `startPicker.hint` and **Close**; arrows move, Escape closes, and with no such worktree it says
   `startPicker.none`. When the person presses a row, or Enter, or **Start an agent here** in the
   centre or on a room in By folder, Atlas shows the start dialog: the title `start.title` with the
   tool and branch, the worktree's folder under `start.folder`, the same three (or four) sentences,
   `start.environment` with **Read settings again**, and **Start** / **Cancel**.
4. When the person presses Start, Atlas starts their Claude Code in a terminal in that worktree,
   switches to the Terminal seat, adds a row at the end of the list with the branch and
   `headline.noWordYet`, selects it and puts the focus in its terminal. Nothing is typed into it; if
   the tool asks whether to trust the folder, the person answers in the terminal (step 1 of the
   slices: every row says this until step 2 brings words).
5. When the agent's hooks send words (step 2), Atlas folds them and the row's headline follows the
   table of architecture 3.7: `headline.readyFirst` at start, `headline.working`, a
   `headline.<reason>` when it stops for the person, `headline.replied` after a reply. Each word goes
   into the session's heard list in memory, and the heard line under its terminal shows the newest.
6. When a row enters "Needs you", Atlas announces it once to assistive technology, the row's mark,
   words and age turn to the waiting colour, and the card counts it. From step 2 the settings
   popover shows `notify.needsYouSetting`, off, with `notify.macWillAsk` under it until macOS has
   been asked. When the person turns it on, Atlas asks macOS once; if macOS refuses, the setting
   goes back off and the popover shows `notify.macRefused` with `notify.openNotificationSettings`.
   With it on, Atlas raises one system notification per wait (`notify.title` and
   `notify.<reason>`), and only then offers the second setting `notify.finishedTurns`, off, which
   adds `notify.replied`. A body holds the branch and the reason's fixed sentence, never vault
   text, a commit subject or agent output. Clicking a notification brings Atlas forward on the
   Terminal seat with that session selected; it sends nothing to the agent. Both settings are kept
   beside the switch in `<app data>/settings.json`.
7. When the person presses ⌘J anywhere in Workshop, or the card, Atlas moves to the Terminal seat,
   selects the session with the longest wait whose headline is "Needs you" and puts the focus in its
   terminal; pressed again, the next. Answering moves no row: the card counts down and names the
   next. When none waits the card shows `next.none`, the key announces it, and nothing opens.
8. When the person presses a row, Atlas shows that session's terminal at its live screen and keeps
   the focus in the list; Enter moves it into the terminal. When the person types in the terminal,
   Atlas carries the keys to the agent in order; ⌘Esc moves focus back to the list. When the person
   presses a link in the terminal's output, Atlas opens it in the browser only if it is an `http` or
   `https` address; any other link, such as `file:` or `javascript:`, opens nothing.
9. **When the evidence is missing or the agent is wrong**: if the person presses Escape while the
   agent works, or answers a dialog Atlas cannot match, the row says `headline.keyUnheard` and the
   column `lead.keyUnheard` until the next word; if no word ever arrives (an untrusted folder, hooks
   off), the row stays on `headline.noWordYet` and the column says `lead.noWordYet` and why that may
   be (`detail.noWordYet`); if Atlas could not make the folder for notices, the column says
   `detail.hearsNothing`. If Work status cannot read the worktree's commits and files, the column
   says `side.changesUnread` and keeps the rest. Atlas never answers for the agent.
10. When the person presses **Open in Changes** in the pane head, Atlas opens Changes for that
    repository.
11. When the person presses the column toggle, Atlas opens or closes the column `side.title`; at a
    window under 1,284 px opening it hides the list with `side.hidList`. The choice is kept for the
    app's run.
12. When the person presses **End** in the column, Atlas asks `end.question` with `end.stops` and
    `end.keeps`, **Keep running** focused. On End, Atlas ends the session by the end rule; the row
    says `headline.ended` and joins the ended group once the pointer is outside the list, and the
    column says `end.result` and, always, `end.detached`. **Dismiss** removes one ended row,
    **Dismiss all** every ended row; neither touches a folder or a file.
13. When the person quits Atlas (menu, ⌘Q, tray) or closes the last window with an agent alive,
    Atlas shows `quit.question` with **Stay**, the default that Return takes, and **Quit**, the
    danger button; Quit ends every session and quits, Stay keeps everything, and a second Quit while the question is open quits.
14. When Atlas starts after a crash, a forced quit or a development rebuild, each session that was
    alive shows a row in the ended group, `headline.lost` with **Dismiss**; selected, the column
    says `detail.lost`.
15. When an update is offered with agents alive, the offer's body is `update.agentsThatEnd` in place
    of its usual text (the offer is a fixed card of at most two body lines); installing
    ends them by the rule first.

## States

The website opens no folder and runs no agent (`.claude/rules/surfaces.md`), so every web cell is
the same: **Out of scope: the website shows the app-only page; it reads no session and has no
switch.** Each macOS cell is what direction A's approved pictures draw (Person and moment), in dark
mode, ko and en, at 1440 × 900 and at the app's smallest window, 1040 × 720, built only from
existing primitives and tokens; the designer's index names the picture of each state and the copy
keys it shows. W3 matches those pictures state by state; states 46 to 50 are not drawn and are
built from the nearest drawn one and this table. The pictures are attached to this spec's pull
request, never committed. "The column" is `side.title`; "the heard line" is the line under the
terminal; "the settings popover" is the one `hostedList.settings` opens.

| # | State | Web | macOS app: what the person sees, and can do next |
|---|---|---|---|
| 1 | The switch off | Out of scope (above) | today's Workshop on By folder, with its two seats only, one line `switch.off` and **Turn on** above the board |
| 2 | The switch's confirm | Out of scope | a dialog: `switch.confirmQuestion`, the three `consent.*` sentences, **Turn on** / `switch.cancel` |
| 3 | On, no session | Out of scope | the Terminal seat: the centre lists the worktrees without a hosted agent under `startPicker.title`, each with `startPicker.newestCommit` (`clock.minutesBack`, `clock.hoursBack`, `clock.yesterday`) or `startPicker.mainFolder` and **Start an agent here**; the list says `panel.empty` under **Start agent**; its foot shows `panel.macMemoryFree` and the gear, whose popover holds `switch.on`, **Turn off** and `switch.offNote` |
| 4 | Start dialog, release build | Out of scope | `start.title`, `start.folder` and the folder, `consent.files`, `consent.endsOnQuit`, `consent.talkNotRead`, `start.environment` with **Read settings again**; **Start** / **Cancel** |
| 5 | Start dialog, development build | Out of scope | as 4, plus `consent.rebuildEnds` |
| 6 | A session starting | Out of scope | **Start** shows `start.starting` and is not pressable twice; the row appears at the list's end with its branch, selected, its terminal in the centre with the focus |
| 7 | No word yet | Out of scope | row `headline.noWordYet` and the start's age; the column says `lead.noWordYet` and `detail.noWordYet`, `side.nothingChanged`; the heard line says `heard.none` |
| 8 | Ready for the first prompt | Out of scope | `headline.readyFirst`; the column says `lead.readyFirst`; the heard line `heard.started`; press the row, Enter, type |
| 9 to 15 | Needs you, one reason each | Out of scope | `headline.approval`, `.question`, `.planDecision`, `.toolForm`, `.replyFailed`, `.limitEnded`, `.signIn`; the row's mark, words and `clock.waitMinutes` in the waiting colour; the card counts it; the column opens with its `notify.<reason>` sentence and `side.heardWhen`; the heard line names it (`heard.approval`, `heard.question`, `heard.planDecision`, `heard.toolForm`, `heard.replyFailed`, `heard.limitEnded`, `heard.signIn`); ⌘J or the card reaches it |
| 16 | Needs you, two reasons at once | Out of scope | `headline.several` with the count; the column says `lead.several`, then one `notify.<reason>` sentence per reason |
| 17 | A key was pressed | Out of scope | `headline.keyUnheard`; the column says `lead.keyUnheard`; the heard line `heard.key`; it lasts until the next word |
| 18 | Working, with helpers | Out of scope | `headline.working` · `helpers.count`; the column says `detail.helpers`; the heard line `heard.helpersStarted`; the working mark moves (still under reduced motion), in secondary ink, so the waiting mark is the only bright one |
| 19 | Replied | Out of scope | `headline.replied`, with `clock.minutesBack`; the column says `notify.replied`; the heard line `heard.replied` |
| 20 | Running, nothing else known | Out of scope | `headline.running`; the column says `lead.running`; the heard line `heard.none` |
| 21 | Ended, with both counts | Out of scope | after the end question's End: the row says `headline.ended` and joins the ended group once the pointer leaves the list; selected, its terminal's last screen stays readable, the heard line says `heard.ended`, and the column says `end.result` and `end.detached`; **Dismiss**. Leftover programs show as ordinary process rows in By folder, one press away |
| 22 | Stopped by itself with an error | Out of scope | `headline.failed` in the ended group; the column says `lead.failed`; the heard line `heard.stopped`; its terminal's last screen stays readable; **Dismiss** |
| 23 | Ended when Atlas stopped | Out of scope | `headline.lost` in the ended group; selected, the pane shows `lead.lost` and `detail.lost` in place of a terminal, with **Start an agent here** and **Dismiss**; the column keeps the worktree's commits and files |
| 24 | The tool not found | Out of scope | the start dialog keeps its place and shows `error.toolNotOnPath` with **Read settings again**; no row |
| 25 | The limit reached | Out of scope | the start dialog shows `error.limit` (count 40) over forty one-line rows; no row |
| 26 | Refused: switch off, worktree gone, repository not granted, start failed | Out of scope | `error.terminalsOff`, `error.worktreeNotListed`, `error.notGranted`, `error.nothingStarted`; no row; the list is as before |
| 27 | The environment fell back | Out of scope | the row is normal; the column's `pane.openRowDetail`, open, says `detail.environmentLogin` or `detail.environmentSeed` beside the six `rowDetailLabel.*` fields |
| 28 | Atlas hears nothing from this session | Out of scope | `headline.noWordYet`; the column says `lead.noWordYet` and `detail.hearsNothing`; the heard line `heard.none` |
| 29 | Forty rows, one terminal | Out of scope | one-line rows (`headlineShort.*` and the age), the card with its count and next, `waitCard.above` and `waitCard.below` for waits out of view; the terminal in the centre; the heard line with ⌘Esc and `pane.backToRows`; room is kept for up to four panes (W4) |
| 30 | The column's details and copy press | Out of scope | the column with `pane.openRowDetail` open: the six `rowDetailLabel.*` fields and `start.folder` with the exact folder; **Copy as text**, then `detail.copied`; closed with `pane.columnClose` |
| 31 | The Mac's free memory | Out of scope | once, at the list's foot: `panel.macMemoryFree` from the Machine domain's existing reading |
| 32 | History cut at the memory ceiling | Out of scope | the row is normal; `pane.openRowDetail`, open, says `detail.linesDropped` or `detail.screenCleared` |
| 33 | Next-waiting key, none waits | Out of scope | `next.none` on the card, announced; focus stays where it was |
| 34 | The quit question | Out of scope | over whatever screen is open: `quit.question`; **Stay** is the default and takes Return, **Quit** is the danger button |
| 35 | The update offer with agents alive | Out of scope | today's offer, its title as today and its body replaced by `update.agentsThatEnd`; install or later, as today |
| 36 | A narrow window | Out of scope | at 1440 × 900 with the column closed: the terminal takes its room and the pane head shows `pane.size`, `changes.open` and `pane.columnOpen`. At 1040 × 720: the list (one-line rows) beside the terminal, the column closed; opening it hides the list (state 44), and closing it brings the list back; the terminal keeps at least 80 columns |
| 37 | Another system's one line | Out of scope | on Windows and Linux, Workshop as today plus `panel.otherSystems`; no switch, no Terminal seat, no start press |
| 38 | Notifications off, macOS not yet asked (step 2) | Out of scope | the settings popover: `switch.on`, **Turn off**, `switch.offNote`, then `notify.needsYouSetting`, off, with `notify.macWillAsk`; turning it on asks macOS |
| 39 | macOS refused notifications | Out of scope | the settings popover: the setting back off, `notify.macRefused` with `notify.openNotificationSettings`, which opens that pane of System Settings; the person turns them on there and ticks the setting again |
| 40 | Notifications on | Out of scope | the settings popover: the setting on, and `notify.finishedTurns`, off; a new wait raises `notify.title` with its `notify.<reason>` |
| 41 | A notification clicked | Out of scope | Atlas comes forward on the Terminal seat with that session selected; nothing is typed |
| 42 | The end question | Out of scope | over a dim: `end.question`, `end.stops`, `end.keeps`; **Keep running** is the default and takes Return and Escape, **End** is the danger button |
| 43 | The worktree picker | Out of scope | under **Start agent**: `startPicker.title` per repository, each worktree without a hosted agent with `startPicker.newestCommit` or `startPicker.mainFolder`, the first focused, `startPicker.hint`, **Close**; Enter or a press opens state 4; with none, `startPicker.none` |
| 44 | The list hidden at 1040 × 720 | Out of scope | the column open beside the terminal, its first line `side.hidList`; closing the column brings the list back |
| 45 | The ended group | Out of scope | at the list's foot, `hostedList.ended` and **Dismiss all**; each ended, failed or lost row with `headlineShort.ended`, `.failed` or `.lost` and **Dismiss**; selected, the column says `end.result` and `end.detached` |
| 46 | The column closed | Out of scope | the terminal takes the room; the pane head shows `pane.size` before `changes.open`; the toggle reads `pane.columnOpen`; the heard line, the card and the marks stay |
| 47 | Commits and files unreadable | Out of scope | the column's changes block says `side.changesUnread`; the rest of the column as usual; closing and opening the column reads again |
| 48 | The worktree on the base branch | Out of scope | the column says `side.sameAsBase` in place of the commits; the files as usual |
| 49 | Sessions in two or more repositories | Out of scope | the list groups rows under each repository's name, start order inside; the card and ⌘J span every group |
| 50 | The switch turned off with agents running | Out of scope | the Terminal seat stays while any hosted session lives, with **Start agent** refused (`error.terminalsOff`); the seat leaves the view switch when the last row is dismissed |

## Copy

English below. Korean is exact and Japanese and Chinese are drafted, in
`messages/{en,ko,ja,zh}/hostedSessions.json` (documents stay English). No headline takes a parameter
other than a count. All keys are under the namespace `hostedSessions`.

| Key | Where it appears | English |
|---|---|---|
| `seat.terminal` | the view switch's first seat, with the switch on | Terminal |
| `panel.title` | the agent list's accessible name | Agents started here |
| `panel.empty` | the list with no session | No agent is running in an Atlas terminal. Choose a worktree and press Start an agent here. |
| `panel.macMemoryFree` | once, at the list's foot | Free memory on this Mac: {amount} |
| `panel.leaveTerminal` | the ⌘Esc hint's accessible name | Press {shortcut} to leave the terminal. |
| `panel.otherSystems` | Windows and Linux | Atlas starts agents in terminals on macOS only. On this computer, Workshop still shows the agents you start in your own terminal. |
| `hostedList.count` / `hostedList.order` | the list head | Agents {count} / in start order |
| `hostedList.start` | the list head's press, which opens the worktree picker | Start agent |
| `hostedList.ended` / `hostedList.clearEnded` | the ended group's heading and its press | Ended {count} / Dismiss all |
| `hostedList.settings` | the gear in the list's foot, and the popover it opens | Terminal settings |
| `waitCard.count` / `waitCard.order` | the card's first line, before ⌘J | Needs you {count} / longest wait first |
| `waitCard.word` / `waitCard.more` | its second line, before the branch and after the age | Next / {count} more |
| `waitCard.above` / `waitCard.below` | the bars for waits scrolled out of view | {count} waiting above / {count} waiting below |
| `clock.waitMinutes` | a waiting row's right slot, the card and the pane head | {count}m |
| `clock.minutesBack` / `clock.hoursBack` / `clock.yesterday` | an idle or no-word row's right slot; a picker row's last commit; under a minute, Work status's `monitor.justNow` | {count}m ago / {count}h ago / yesterday |
| `helpers.count` | a working row after `headline.working`, and a one-line row | {count, plural, one {# helper agent} other {# helper agents}} |
| `pane.size` | the pane head, while there is room | Commits {commits} · Uncommitted files {files} |
| `pane.columnOpen` / `pane.columnClose` | the column toggle's accessible name and tooltip; the second also on the column's close press | Show this agent / Hide this agent |
| `pane.backToRows` | after ⌘Esc at the heard line's end, with the terminal focused | Back to list |
| `pane.openRowDetail` | the column's closed disclosure for the technical facts | Details |
| `heard.label` | the heard line under the terminal | Heard by Atlas |
| `heard.none` | the heard line before any word | Nothing heard yet |
| `heard.started` / `heard.prompt` / `heard.toolDone` / `heard.helpersStarted` | the heard line, one name per word, with its clock time (step 2) | Started / Got your prompt / Tool finished / Started {count} helper agents |
| `heard.approval` / `heard.question` / `heard.planDecision` / `heard.toolForm` | same | Asked for approval / Asked a question / Offered a plan / A tool asked for input |
| `heard.replyFailed` / `heard.limitEnded` / `heard.signIn` / `heard.replied` | same | Reply failed / Usage limit reset / Asked to sign in / Replied |
| `heard.key` / `heard.ended` / `heard.stopped` | same, for a key and the end of the program | You pressed a key / Ended / Stopped with an error |
| `side.title` | the column's heading | This agent |
| `side.hidList` | the column's first line, when it hid the list | The window is narrow, so the agent list is hidden. Close this column to see it again. |
| `side.heardWhen` | under the column's sentence | Heard at {time}. |
| `lead.working` / `lead.readyFirst` / `lead.running` | the column's sentence | It is working. / It is ready. Type your first prompt in its terminal. / It is running. Atlas can tell nothing else about it. |
| `lead.keyUnheard` / `lead.noWordYet` | same | You pressed a key in its terminal. Atlas has heard nothing since. / No word from this agent yet. Look at its terminal. |
| `lead.several` / `lead.failed` / `lead.lost` | same | {count} things need you. / It stopped by itself with an error. Its last screen is still in the terminal. / It ended when Atlas stopped. |
| `side.hour` / `side.now` | the hour strip's two ends (step 2) | States heard over the last hour / now |
| `side.hourSentence` | under the hour strip, and its accessible name; `{parts}` joins the `hour.*` parts that are not zero | Last hour: {parts} |
| `hour.working` / `hour.needs` / `hour.idle` / `hour.unknown` | the parts of that sentence | working {count} min / needing you {count} min / waiting for a prompt {count} min / no word {count} min |
| `side.commits` / `side.commitsGloss` | the changes block's first heading and its gloss | Commits {count} / saved changes, not merged yet |
| `side.files` / `side.filesGloss` | its second heading and gloss | Uncommitted files {count} / changes not saved yet |
| `side.more` | under a cut list | {count} more |
| `side.nothingChanged` | the changes block with no commit and no file | Nothing has changed yet. |
| `side.sameAsBase` | in place of the commits, for a worktree on the base branch (not drawn) | This worktree is on {branch}, so no commit waits to be merged. |
| `side.changesUnread` | in place of the changes block when Work status could not read them (not drawn) | Atlas could not read this worktree's commits and files. Close and open this column to read them again. |
| `side.beganAt` | under the folder | Started at {time} |
| `switch.off` | the switch's line above the board in By folder, off | Atlas does not start agents on this computer. |
| `switch.turnOn` | its press | Turn on |
| `switch.confirmQuestion` | the confirm's title | Let Atlas start agents on this computer? |
| `switch.confirm` / `switch.cancel` | the confirm's presses | Turn on / Cancel |
| `switch.on` | the settings popover's first line | Atlas can start agents on this computer. |
| `switch.turnOff` | its press | Turn off |
| `switch.offNote` | under it | Turning this off stops new starts. Agents already running keep running until you end them. |
| `consent.files` | the confirm and the start dialog | The agent can read and change your files, starting in this worktree, as in your own terminal. Folders you allowed Atlas open for it without asking. |
| `consent.endsOnQuit` | same | The agent ends when Atlas quits. |
| `consent.talkNotRead` | same, and in the column | Atlas does not read what you and the agent say to each other. |
| `consent.rebuildEnds` | same, development build only | This development build restarts when its code changes, and agents started in it end then. |
| `start.button` | each worktree in the Terminal seat's centre, each room in By folder, a lost session's pane | Start an agent here |
| `startPicker.title` | the worktree picker and the empty centre, per repository | {repo} · worktrees with no agent: {count} |
| `startPicker.newestCommit` / `startPicker.mainFolder` | a picker row's right side | last commit {ago} / main folder |
| `startPicker.hint` / `startPicker.close` | the picker's foot | Asks once before starting / Close |
| `startPicker.none` | the picker with nothing to start (not drawn) | Every worktree Git lists already has an agent here. |
| `start.title` | the start dialog | Start {tool} in {branch} |
| `start.folder` | the dialog's folder label, and the folder's label under the column's details | Folder |
| `start.confirm` / `start.cancel` | the dialog's presses | Start / Cancel |
| `start.starting` | Start while starting | Starting |
| `start.environment` | the dialog's detail | Your shell's settings were read at {time}. Variables a folder hook adds when you enter a folder are not included. |
| `start.readSettingsAgain` | its press | Read settings again |
| `headline.ended` | row | Ended |
| `headline.failed` | row | Stopped by itself with an error |
| `headline.lost` | row | Ended when Atlas stopped |
| `headline.noWordYet` | row | Look at its terminal. No word yet |
| `headline.signIn` | row | Needs you: sign in |
| `headline.replyFailed` | row | Needs you: the reply failed |
| `headline.limitEnded` | row | Needs you: the usage limit has reset |
| `headline.question` | row | Needs you: question |
| `headline.planDecision` | row | Needs you: a plan to approve |
| `headline.toolForm` | row | Needs you: a tool asks for input |
| `headline.approval` | row | Needs you: approval |
| `headline.several` | row, two or more reasons | Needs you: {count, plural, one {# thing} other {# things}} |
| `headline.keyUnheard` | row | Key pressed. No word since |
| `headline.working` | row | Working |
| `headline.readyFirst` | row | Ready. Waiting for your first prompt |
| `headline.replied` | row | Replied. Waiting for your next prompt |
| `headline.running` | row | Running |
| `headlineShort.approval` / `headlineShort.question` / `headlineShort.planDecision` / `headlineShort.toolForm` | a one-line row (forty rows), before the age | Approval / Question / Plan / Tool input |
| `headlineShort.signIn` / `headlineShort.replyFailed` / `headlineShort.limitEnded` / `headlineShort.several` | same | Sign in / Reply failed / Limit reset / {count} things |
| `headlineShort.noWordYet` / `headlineShort.keyUnheard` / `headlineShort.working` / `headlineShort.readyFirst` / `headlineShort.replied` / `headlineShort.running` | same | No word / No word / Working / Ready / Replied / Running |
| `headlineShort.ended` / `headlineShort.failed` / `headlineShort.lost` | same, in the ended group | Ended / Error / Ended with Atlas |
| `detail.noWordYet` | the column | It may be asking whether to trust this folder, or its hooks are off. |
| `detail.helpers` | the column's sentence while helpers work | {count, plural, one {# helper agent it started is} other {# helper agents it started are}} working. |
| `detail.lost` | a lost session's pane | Atlas stopped without quitting: a crash, a forced quit or a rebuild. The agent's terminal closed with it. Programs it left may still be running; they show as processes in the By folder view. To continue, start the agent in this worktree again and use its own resume. |
| `detail.environmentLogin` | the column's details | Your shell's interactive settings did not finish loading, so the agent got your login settings only. Tools those settings add may be missing. |
| `detail.environmentSeed` | the column's details | Your shell's settings did not finish loading, so the agent got a minimal environment. Tools your settings add may be missing. |
| `detail.hearsNothing` | the column | Atlas hears nothing from this session: the folder for its notices could not be made on this Mac. The row cannot say why the agent waits; look at its terminal. |
| `detail.linesDropped` | the column's details | This terminal reached its 10 MiB memory limit. Older lines were dropped; {count, plural, one {# line is} other {# lines are}} kept. |
| `detail.screenCleared` | the column's details | This terminal's screen alone passed its 10 MiB memory limit and was cleared. The agent keeps running, and its next output draws again. |
| `detail.copy` | the column's press, at its left | Copy as text |
| `rowDetailLabel.life` / `rowDetailLabel.evidence` / `rowDetailLabel.helpers` | the first three field labels in the column's details | Life / Evidence / Helpers |
| `rowDetailLabel.wordsIgnored` / `rowDetailLabel.environmentReadFrom` / `rowDetailLabel.agentToolVersion` | its next three | Words ignored / Environment read from / Agent tool version |
| `detail.copied` | after it | Copied. The text holds what this detail shows, never what the terminal showed. |
| `end.button` | the column, alone at its right; the end question's danger press | End |
| `end.question` | the end question's title | End the agent in {branch}? |
| `end.stops` / `end.keeps` | its two sentences | The agent and the programs it started end. Its work stops where it is. / The folder's files and commits stay. Its {count} uncommitted files are not deleted. |
| `end.keep` | its default press | Keep running |
| `end.result` | the column after End | Ended {count, plural, one {# program} other {# programs}}. {running, plural, one {# listed program is} other {# listed programs are}} still running. |
| `end.detached` | the column after End, always | Programs the agent detached earlier may still be running, and Atlas cannot see them. |
| `end.dismiss` | an ended, failed or lost row; a lost session's pane | Dismiss |
| `changes.open` | the pane head, at every width | Open in Changes |
| `next.label` | the key's label, and the card's accessible name and tooltip | Next agent that needs you |
| `next.none` | the card and the key, when none waits | No agent needs you right now. |
| `quit.question` | the quit question | {count, plural, one {# agent will end.} other {# agents will end.}} Quit Atlas? |
| `quit.quit` / `quit.stay` | its presses | Quit / Stay |
| `update.agentsThatEnd` | the update offer | Installing ends {count, plural, one {# agent} other {# agents}} running in Workshop. |
| `notify.title` | a notification's title (step 2) | The agent in {branch} needs you |
| `notify.signIn` | its body, per reason, and the column's sentence | Its agent tool asks you to sign in. |
| `notify.replyFailed` | same | Its reply failed. Look at its terminal. |
| `notify.limitEnded` | same | Its usage limit has reset. It continues when you tell it to. |
| `notify.question` | same | It asks you a question. Answer it in its terminal. |
| `notify.planDecision` | same | It offers a plan for you to approve or change. |
| `notify.toolForm` | same | A tool it uses asks for your input. |
| `notify.approval` | same | It asks for your approval. Answer it in its terminal. |
| `notify.replied` | only with finished turns on; always the column's sentence after a reply | It replied and waits for your next prompt. |
| `notify.needsYouSetting` | the settings popover's notification setting, off until turned on (step 2) | Notify me when an agent needs you |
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
and one count form, one each for a key, working and running, and two for a reply. Every headline
has one short form (`headlineShort.*`), a closed list of its own, never a headline cut in code; a
working row with helpers adds `helpers.count`. The heard line names the words that change what a
person would do (a prompt, a request, a finished tool, a reply, helpers starting, a failure, a
key, the program's end) with the `heard.*` names; the other words of the word table (a compaction,
a refusal, a closing word, a notice, a helper's finish) are folded but not named, so the line skips
them. One thing keeps one word: a helper is always a "helper agent", and Korean uses one word for
each thing in every string, fixing the one place (`detail.helpers`) that used another. The
announcement of a new "Needs you" uses `notify.title` and its reason's `notify.*` body, so a
screen reader, a notification and the column say the same words. ko and en are exactly as the
approved pictures draw them; ja and zh are drafts. Three keys (`side.sameAsBase`,
`side.changesUnread`, `startPicker.none`) are for states the pictures do not draw.

## Edge cases

- **Zero sessions**: state 3. **One**: the terminal opens beside its row in the Terminal seat.
  **Forty**: state 29; the 41st start shows `error.limit`; forty heard lists hold at most 240 KiB.
  **An hour strip with under an hour**: the strip is drawn against the full hour, empty
  before the start, and `side.hourSentence` counts only the minutes since the start. **Longest
  names**: a branch over 120 bytes and a worktree id over 64 are cut with a mark, never inside a Hangul syllable; a repository's path appears once in the
  session list, and 40 rows on the longest-names fixture fit in 32 KiB (budget 11).
- **First run**: the switch is off and nothing new starts, loads or opens a socket until the first
  start (budget 22). The first start captures the shell's environment once for the app's run.
- **Hangul**: typed Korean commits each syllable once and Enter while composing does not send early
  (P2, then W2); a Hangul branch name is drawn whole, and a branch cut in a 252 px list is cut
  between syllables with the whole name on hover and in the pane head; decomposed Hangul output is
  counted in the memory ceiling.
- **A moved, renamed or unreadable folder**: a worktree Git no longer lists is refused at start
  (`error.worktreeNotListed`); a repository no longer granted is refused (`error.notGranted`), and
  at the next start its lines are deleted unshown. A worktree removed while its agent runs keeps
  its row until the agent ends; its column says `side.changesUnread`.
- **Two acts at once**: Start is not pressable twice while starting; End pressed twice ends once;
  quit while an End waits shares that one wait; a second Quit while the question is open quits; a
  row that ends while the pointer is in the list stays in place until the pointer leaves; ⌘J pressed
  while the end question is open does nothing until it is answered.
- **Offline**: Atlas needs no network. The agent tool may; a failed reply shows
  `headline.replyFailed` once its word arrives.
- **A damaged or newer file**: a truncated settings or line file starts the app with the switch off
  and no rows; a file with a higher format number is never rewritten.

## Out of scope

- Creating a worktree, merging or cleaning one: a press that writes Git needs its own exception
  and record (architecture 7.10).
- A first prompt, or any text Atlas composes into a terminal: nothing the person typed may appear
  in a process's arguments.
- Answering from the row or from a notification: the request would have to be read from a payload,
  which the helper never reads.
- Changes on one worktree, and the map's terms for a change: the review step after the beta.
- Force end with `SIGKILL`: no program was seen to outlive the closing terminal and `SIGTERM`.
- Survival across quit, update and crash: step 4, with its own spec and record 3.
- Codex: an adapter with its own word table and copy, later.
- An agent starting, typing into or approving a session, or a session Atlas did not start.
- Windows and Linux terminals: one line (state 37).
- System notifications in step 1: they arrive with words in step 2 (N3).
- The hour strip and the heard line in step 1: they draw words, which arrive in step 2 (N3); in
  step 1 the heard line says `heard.none` and the column has no hour strip.
- A per-row activity chart of files changed: it needs a watcher on every worktree, which the
  budgets forbid; the hour strip, from words already heard, is the one chart, for one session.
- Tabs in the column (files, checks, ports): the column holds one agent's facts; Changes holds the
  review.
- Moving to the next wait by itself after an answer: Atlas cannot tell that the person answered,
  only that a key was pressed.

## Acceptance criteria

1. **Given** the switch off, **when** every existing Workshop spec runs, **then** each passes
   unchanged, Workshop opens on By folder with its two seats even with `terminal` remembered, and
   the app holds no new socket or thread; **given** it on, **when** the person starts
   an agent on a listed worktree, **then** the stand-in agent runs there with the fixture tool found,
   a fixture found only on the captured shell's `PATH` is found, of two candidates the first on that
   `PATH` wins, and no planted app variable is in its environment (criteria 1, 12; T1, T4a, T4b
   tests; W3 spec).
2. **Given** a running session, **when** the person types Korean, Shift+Enter and a multi-line
   paste, **then** each line of P2's checklist passes in the real WebView, typed by the owner (2;
   P2 record, W2 tests).
3. **Given** the stand-in agent's scripts and the paid turn's eighteen words, **when** each word or
   key is folded, **then** every headline equals the expected one, outside the three committed
   differences and the committed pairs, with no clock advanced, for one session and for forty, and
   no headline message takes a parameter other than a count (3, 4, 5, 11; N0, N1 tests, N3 spec,
   W3's message check).
4. **Given** a session, **when** the person presses Open in Changes in the pane head, at 1440 × 900
   and at 1040 × 720, with the column open and closed, **then** Changes opens with that row's
   repository chosen, and the row and the pane head show its branch; **and**, at both sizes, with
   the longest branch, forty rows and a full column, the five fit rules hold: the pane head drops
   `pane.size` before anything else, the heard line keeps as many of the newest items as fit and no
   cut item, a short column folds its two lists to headings, then drops the hour strip, and keeps
   its sentence, the card drops `waitCard.more` before it cuts the branch, and a terminal with fewer
   rows than its height draws from the top (6; W3 browser spec, a geometry check per rule).
5. **Given** the six-program script, **when** the person presses End and answers the end question
   with Keep running, **then** nothing ends; **when** they answer End, **then** five programs end,
   the column shows `end.result` with 5 and 1 and `end.detached`, within two seconds of the test's
   clock, and no stranger holding the root's old number is signalled (7; T3 tests, W3 spec).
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
   moves none (9, 10; T4b, N2, W2 tests, W3 spec).
8. **Given** three sessions on "Needs you" that began waiting in a known order, **when** the person
   presses ⌘J from the list, from By folder and from inside a terminal, or presses the card,
   **then** the Terminal seat shows the oldest with the focus in its terminal, then the next, a key
   pressed in a terminal moves no row, and with none waiting `next.none` is announced and nothing
   opens (15; W3 keyboard-only spec);
   **given** the 40 scripts, **when** they run with notifications off, then on, then with finished
   turns on, **then** off raises none and asks macOS nothing, on raises one per wait naming its
   reason with no marker from the vault or the agent in its body, finished turns add
   `notify.replied`, and a click opens that terminal and sends nothing (16; N3 tests, R2 walk).

## Risks

Assume it shipped and failed. The three likeliest reasons:

1. **The rows say the wrong thing on the real tool.** Part of the word table rests on the tool's
   reference, not on a run. *Answer:* the table is data in the start plan; the first minutes of the
   walk decide between it and the reserve table (R2); N1 replays the paid turn; the walk counts every
   wrong headline, and if that count is the larger annoyance the word table comes before survival.
2. **Losing agents feels like a defect.** A development rebuild or a crash ends every agent.
   *Answer:* the question at Quit and at the last window, the count on the update offer, the
   development-build sentence, "Ended when Atlas stopped" rows from the line file; the walk counts
   losses, and survival is the next step if they dominate.
3. **Typing or page memory fails in the app's own WebView.** Korean composition and forty
   show-and-leave cycles were measured only in headless browsers. *Answer:* P2 runs before T1 with
   the owner typing and reads the page's memory; a failed line changes W2's shape, and a native view
   is the named alternative (architecture 18.3).

## Slices

The slice plan's steps 1 to 3, as it gives them, except W4, which is under Later here; the slice
plan stays their owner.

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
| **W1** the page link | `src/shared/lib/core-link/**` (`call`, `open`, the fan-out, the fact-sheet store, the typed fake helper); `src/entities/hosted-session/**`; one new typed helper for browser specs, `tests/e2e/support/fake-commands.ts`, used by the new specs only (50 spec files install their own stand-in today and are not touched) | C0 | **budget 13**: one changed row among forty re-renders one row; one signal causes one refetch; a signal during a fetch causes exactly one more; a reply built from older numbers is dropped; **budget 1**: with 40 silent sessions and one minute on the test's clock, 0 calls and 0 signals; 0 timers outside the Terminal seat, and on it exactly one, the 60-second age tick of `src/widgets/hosted-sessions-panel/`, which calls nothing and is gone while the seat or the window is hidden; a planted `setInterval` in a new folder fails the timer count; a file of wrong calls and a file of wrong fakes fail `tsc` when any line compiles; 10,000 one-byte ordered writes reach the fake in order; `replyIsCurrent` lives here and the open-folder module imports it (that one import line is handed to the in-flight lead) | Sonnet, with one independent review: the store is the page's core primitive |
| **W2** the terminal widget | `src/widgets/hosted-session-terminal/**`; `src/features/session-typing/**`; two lines of `package.json`, handed to the lead | P2, W1, T2's fixtures | P2's checklist as tests wherever a test can hold it; the widget writes nothing back for any of the nine queries; T2's fixtures replayed through the headless page terminal with the width add-on match cell for cell, cursor column included; the click that gives focus sends no mouse report, opening sends nothing, and a file dropped on the terminal types nothing; the widget holds no `call` or `open` and imports no other widget; **budget 6**: the pane keeps one terminal object and reuses it, resetting it and writing the snapshot when another session is shown; after forty show-and-leave cycles the counts of terminal objects, DOM nodes under the pane and listeners equal those after the first; one open stream for the session on screen, 0 for any other, 0 streams and 0 frames drawn with the page hidden; frames are written as they arrive and acknowledged from the terminal's write callback; **budget 7**: its history is 1,000 lines; the terminal's 16-colour palette is chosen here from existing tokens, and any new token arrives with its `docs/DESIGN-SYSTEM.md` entry; **budgets 8 and 9**: the WebGL add-on is not in the lock file and the terminal library is absent from the initial chunk; one stated shortcut leaves the terminal from the keyboard; **no element of the widget or its host is positioned, sized or coloured from the terminal's content: the widget reports no cell, line or detected dialog to the page, and a fixture that draws a dialog box with box-drawing characters adds no page element and moves none**; **the terminal's link handler accepts `http` and `https` only and opens them through the app's existing external opener (`isExternalHttpUrl`) on a press; planted OSC 8 links with a `file:`, a custom-scheme and a `javascript:` address open nothing, on a press or not**; the page's memory with one terminal open is written down from the real WebView, beside P2's reading | Sonnet |
| **W3** the Workshop panel | new files: `src/widgets/hosted-sessions-panel/**`, `src/features/hosted-session-start/**`, `src/features/hosted-session-end/**`, edits to `messages/<locale>/hostedSessions.json` in four locales (created by P0), the shell's quit question (`src/app/providers/QuitQuestion.tsx`), a small shared function that sets the Changes screen's remembered repository. One block each in existing files: `WorkStatusPage.tsx` (the Terminal seat in the view switch, mount the panel as that seat with the terminal in it outside `WorkBuilding`, and fill the start-press slot), `src/shared/lib/preferences/work-status-preferences.ts` (the value `terminal`), one slot in `src/widgets/work-tracks/` that the page fills with the start press, so the two widgets import neither each other, `AppShell.tsx` (mount the question), `src/i18n/workbench-namespaces.ts` (the new namespace), `ChangeBriefingPage.tsx` (use the shared key) | T4c, W2, direction A approved | the screens match direction A's approved pictures state by state, at 1440 × 900 and 1040 × 720 (a browser spec per state on the typed fake; `pnpm ui:look` captures attached to the pull request); **the Terminal seat is the view switch's first seat with the switch on and absent with it off, where a remembered `terminal` reads as `folder`; leaving the seat ends nothing; the seat stays while a hosted session lives after the switch is turned off**; **at window widths 1040, 1283, 1284, 1343, 1344 and 1440 the terminal is at least 80 columns, the list and column widths follow the Layout rule, and under 1284 opening the column hides the list with `side.hidList` and closing it brings the list back**; rows turn one line only when live rows at 56 px exceed the list, never while the pointer is in it; the above and below bars count the waits out of view and scroll without selecting; an ended row joins the ended group only once the pointer is outside the list; the card does what ⌘J does; **no element is positioned from terminal content** (W2's fixture, inside the panel); the focus edge and the ⌘Esc hint follow the focus; the worktree picker and the empty seat's centre show only worktrees Git lists that have no hosted agent, and the picker opens the start dialog on Enter; **Turn off and the notification settings are reached only through the list foot's gear (`hostedList.settings`), and the list head has no search**; a lost session's pane shows `detail.lost` with Start an agent here and Dismiss; **the five fit rules (Layout) each have a geometry check at 1440 × 900 and 1040 × 720**; the end question's default is Keep running, taken by Return and Escape, and End is the danger button; **the 60-second tick is the page's only timer and lives only on the Terminal seat (W1's count), and no headline, row order or ⌘J target changes when it fires**; the column's commits and files are read through Work status's existing worktree read only when the column opens, the selection changes or the session's headline changes: 40 silent sessions for a minute cause 0 reads; the start dialog shows its sentences in four locales, with the fourth sentence only in a development build; the switch's line turns hosted terminals on after its confirm and off again, and off refuses a start; a started stand-in shows a row with its branch and, opened, its live screen; "Open in Changes" opens Changes with that row's repository chosen; after End the row shows the detached-programs sentence, always, and the two counts; the quit question shows the number of agents and its two answers work; a `Lost` row shows its sentence and can be dismissed; the column has a press that copies it as text, and for a session whose terminal printed a planted marker, with one in its environment, the copied text holds neither, nor any commit subject or file name; the panel shows the Mac's free memory from the Machine domain's existing reading; **a keyboard-only spec starts, opens, leaves and ends a session without a pointer**; **the next-waiting key opens the session with the longest wait whose headline is "Needs you", then the next, and says so when none waits** (problem, goal 1 criterion 15); **⌘J has its own listener, registered ahead of the page's other key handlers, and acts on ⌘ alone: Ctrl+J reaches the terminal as the agent's newline, and ⌘J works with focus in a text input and in the terminal; it is not routed through `useTypingShortcut`, which treats Ctrl as ⌘ and skips text inputs; the terminal is not mounted inside `WorkBuilding`, whose Escape handler ignores modifiers, so ⌘Esc and a lone Escape reach their own owners**; rows keep their start order and never move under the pointer; the header's waiting count includes hosted rows on "Needs you" in every view; the quit question's default answer is Stay, taken by Return, and Quit is the danger button; with agents alive the update offer's body is `update.agentsThatEnd` in place of its usual body; a change to "Needs you" is announced once; the activity mark does not move under reduced motion; with the switch off every existing Workshop spec passes unchanged against `main`; no headline's message takes a parameter other than a count (a check over the four message files); the locale parity check passes for the new files; `pnpm ui:audit` passes; the panel uses no new token | Sonnet |

### Step 2: rows that say why

| Slice | Owns | Needs | Done when (each can fail) | Builder |
|---|---|---|---|---|
| **N1** the fold | `session-progress/src/fold/`, `session-progress/src/keys/` | N0 | traces, each a test: **a session that has only started says "Ready. Waiting for your first prompt"**; **Escape while working with no dialog open says "Key pressed. No word since", and a tool finishing after it says "Working"**; **a question of three keys says "Needs you: question" after the first and the second key and "Working" on its closing word; dismissed with Escape, it leaves at once and the row says a key was pressed**; **a helper whose finish word never comes holds "Working" until the idle notice, which sets the count to zero and applies the remembered reply**; **the tool's own denial and its request give "Working" in either order, and a denial that arrives after the reply's finish gives "Replied"**; an approval then any tool finishing still says "Needs you: approval"; **an approval raised by a word, then a finished reply, still says "Needs you: approval"** (the real turn's case); an approval then a key says "Key pressed. No word since", and a tool finishing after it says "Working"; pointer movement, a focus report, an arrow and a paste containing "1" release nothing; two approvals and one key remove both and set `key_unheard`; a closing word after the reply's finish does not say "Working"; a reply that finishes while a helper lives, and that helper's finish, give "Replied" in either order; a permission notice while a question is open raises nothing; **a permission notice that arrives after the answer raises `Approval` from a notice, and the next finished reply or prompt releases it**; a finished reply with no helper alive says "Replied. Waiting for your next prompt", and with a helper alive says "Working"; a helper's finish that was never started leaves the count at zero; a failed reply of the sign-in kind outranks an open approval; `/clear` never shows "Ended"; a word with no row is ignored; **in every script each adjacent pair of words is swapped and the headline after the pair compared; the pairs allowed to differ are a committed list, each with its reason, that starts with three kinds: a session start and a turn beginning; a request and its own closing word; the permission notice and a closing word**; the reserve word table (7.6) is a second fixture and passes the same scripts with its own expected headlines; a word table generated at random folds without a panic and obeys its own rows; **the order of words of the real turn (section 12) gives the headline written beside each step**; against every script of the stand-in agent, the headline equals the script's truth except in the three committed differences; random bytes into the key parser never panic | Opus, reviewed (parsing code) |
| **N2** the helper, the notice socket, the hooks, and the glue | `src-tauri/crates/notice-helper/**`; `session-terminals/src/notices/`; the adapter's hook entries and word table in `hosted-sessions`; in `terminal_holder/`, the path from a word or a key to the fold and from a changed status to the sheet; a script that builds the helper beside the development app, the way `mcp:build-binary` does for the tool server, with its row in `docs/DEVELOPMENT-CHECKS.md` | T4b, N1, A0 | a helper path with a space and a quote works; a wrong token moves nothing; a connection that says nothing is closed (the test's clock); random input causes no panic; an over-long or misspelt word is dropped; a 1 MiB hook input does not block the stand-in (the helper drains it unread); the helper's dependency closure is the standard library; the socket file has a new name for each run and files left by an earlier run are removed at start; the adapter's hook entries are a golden file that names the tool version it was last checked on, in which the approval entry excludes the question tool and the plan tool and the helper-finished entry needs a non-empty helper type; **a test in the page's test runner applies the reference's matcher rule, with JavaScript's own regular expressions, to that file and a list of tool names (the question tool, the plan tool, a shell tool, a tool-server tool, an empty name) and fails unless exactly one approval entry fires for each and the helper-finished entry does not fire for the empty one**; the reserve table's entries are a second golden file with no matcher on the approval, tool-finished and helper-finished entries; a word the table has no row for changes nothing; the word table reaches the fold as data: a test table that maps an invented word to a reason is obeyed with no code change; **in Rust, with no window: a word sent to the socket changes the sheet's headline with no clock advanced**; **budget 14**: one word causes at most one signal, and none when the headline, the helper count and the life are unchanged; **the heard list: each folded word, key event and exit is appended with the headline after it; at most 256 entries a session and none older than 61 minutes of the test's clock, the headline before the oldest kept; forty full lists hold at most 240 KiB by the counting allocator; one command returns one session's list; the list is in no signal, fact sheet, log or file, and a planted marker never reaches it**; the sheet's row carries the time its wait began and the time of its last word, and budget 11's 32 KiB still holds; with a long home path the socket is in the per-user temporary folder or the rows say Atlas hears nothing | Opus, reviewed |
| **N3** the rows | the panel's rows, the column's sentence, its hour strip and the heard line under the terminal; the reason strings in the four `hostedSessions.json` files; the notification settings beside the switch in the settings file Consent owns; `tauri-plugin-notification` (2.8.1, Apache-2.0 OR MIT), handed to the lead | N2 | 40 stand-in agents, each on a different script: every row's headline equals its script's expected headline at every step; a stand-in that asks a question shows "Needs you: question"; no clock is advanced in any of these tests; one changed row redraws one row; the column's Details shows evidence, helper agents, words ignored and the environment source, and the headline shows none of them; the column's sentence is the reason's `notify.*` body for "Needs you", `detail.helpers` while helpers work and `lead.keyUnheard` after a key; **the hour strip's minutes per state equal each script's timeline to the minute, and `side.hourSentence` names them; the heard line shows as many of the newest as fit, consecutive repeats merged; both are read for the selected session only, on open, on a selection change and on that session's own signal, and 39 silent sessions cause no read**; **notifications are off until the person turns them on in the panel, and the system's permission is asked only then; with them on, a system notification is raised once when a row enters "Needs you", naming the reason, and never for a finished turn, a helper or a request the tool approved by itself unless finished turns, a second setting, are also on; over the 40 scripts no wait raises two** (goal 1 criterion 16); a body holds only the branch and the reason's fixed sentence, never vault text or agent output (a planted marker in both is absent); a click focuses Atlas and opens that session's terminal and sends nothing to it; permission not yet asked and permission denied each show their line in the panel | Sonnet |

### Step 3: onto a beta

| Slice | Owns | Done when (each can fail) | Builder |
|---|---|---|---|
| **R1** packaging | `tauri.conf.json` (the helper as a bundled program), packaging scripts, `Info.plist`, the notice builder's sentence, the update offer's line; `docs/DEVELOPMENT-CHECKS.md`, `docs/features/work-status.md` | the bundled helper shows the hardened-runtime flag and no entitlements; `pnpm licenses:check` and `pnpm notice:build` pass, and the notice no longer says its Rust list covers two programs only; with a live hosted session the update offer names how many agents will end, and installing ends them by the rule first; the updater's configuration names its public key and an unsigned manifest installs nothing (the updater's door gets its test); a Linux and a Windows build compile without the terminal crates and Workshop shows the one line; the pull request states the app's size before and after | Sonnet; Opus for the release workflow |
| **R2** the walk on a beta | a checklist in the pull request | on one release-signed beta: **first, which word table ships: one approval of a shell command must raise `approval-asked` and one question only `question-asked`, or the reserve table is switched in**; the agent tool's version, written into the adapter's golden file; a start in a trusted worktree; a start in a new worktree (is trust asked again? the row says "no word yet"); Korean typing; an approval, a denial, a question, a plan, each with its row; an approval answered within two seconds (does the notice still come?); an approval and a denial inside a helper; an interrupt while a helper runs (does its finish word come?) and whether the idle notice is ever seen; a failed reply and the idle notice if they occur; "Open in Changes"; End, with the two counts; Quit with agents alive (the question), Cmd+Q twice, the last window's close button, Dock Quit; a forced quit, then the rows at the next start; an update with a live session; an agent's first touch of Documents shows a prompt that names Atlas with honest text; forty stand-in agents printing while the map is used; one VoiceOver pass over the list and a terminal; how many times agents were lost, and how; **how many times a row's headline was wrong, and which**; how often the owner scanned the list instead of using the next-waiting key; how many notifications were raised, and how many were not wanted. Then the switch's default may turn on | owner and the lead |

## Later

1. **Two to four panes side by side** (slice W4, goal 1 criterion 18): right after W3 in the
   slice plan, once P2's four-pane memory reading is in; direction A keeps the room. Its first form
   may be one preview of the next waiting terminal in the column's place, at the terminal's real
   width or not at all: next if the walk shows the person reading the next question while answering.
2. **Changes on one worktree, then the review step** (C1 and its spec): what only Atlas does;
   next after the beta by decision.
3. **Agents survive quit** (step 4): next if the walk finds lost agents the larger annoyance.
4. **The Codex adapter**: when the owner runs Codex agents in Atlas.
5. **A new worktree on a press**: when starting work, not answering it, becomes the friction.
6. **Answering from the row**: when the walk shows terminals opened only to press 1.
7. **An agent may ask for a session**: when forty presses are the friction (problem 1.13).
8. **Force end**: when a program is seen to outlive the closing terminal and `SIGTERM`.

## Owner question

None. Every choice was taken in the architecture's section 14. Two were decided here: the keys
(⌘J, ⌘Esc), reversed by a Revisions line if D1 finds a collision; and the Korean, Japanese and
Chinese copy living in `messages/<locale>/hostedSessions.json` from this slice, because documents
stay English (`pnpm docs:language`), reversed by moving them, which W3 would otherwise create.
Three more were decided by the lead with direction A, each reversed by a Revisions line: End asks
once, because ending stops work mid-step and nothing on screen undoes it; wait ages tick once a
minute on the Terminal seat only, because the wait's length is the fact that orders the next key
and a clock time ("since 2:31 PM") makes the person do the subtraction; and the heard list lives in
memory, capped, because the column's "why" needs the last hour and disk would be a second store.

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
