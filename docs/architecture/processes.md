---
title: "Processes: who lives where, who restarts whom, and the keeper"
doc_type: architecture
status: current
area: architecture
date: 2026-12-21
---

# Processes: who lives where, who restarts whom, and the keeper

**In one minute.**

- **A thing lives in the process whose lifetime it needs, and in no longer-lived one** (core spec
  principle 3, kept). The page draws. The app process holds every rule and every fact. A keeper holds
  one hosted agent's handles and nothing else.
- **Inside the app process everything long-lived is an actor**: one task, its own state, one bounded
  inbox. A **restart guard** starts every actor and restarts one that fails, a limited number of
  times. An actor holds nothing it cannot rebuild from its sources, so a restart costs a moment of
  *unknown* and no data.
- **Every wait has a deadline and can be cancelled.** A read stops when nobody needs it. An act is
  never cancelled because its caller went away.
- **Order of work:** conversations move from the page into the app process; then an attempt
  can resume from files; then the keeper; then bots. The keeper makes the common case cheap (an
  update, a crash). It is not what makes a run correct.
- **One keeper per hosted agent, born and ended with it.** It keeps only lines the engine has
  not acknowledged, stops reading the agent when that is full, and never upgrades.

Words: [glossary.md](glossary.md). Numbers: [quality-and-budgets.md](quality-and-budgets.md).

**What runs today.** The page, the app process, agent programs, tool servers and the outside agents. Of the
actors in section 3 none exists: a task's conversation is a value behind one lock, and there is no restart
guard: the door runs a press on a blocking thread of its own, the lanes for the process table and load are built,
and the rest comes with S20 and S21 (the keeper) and S22 (runs). The hub waits with S08.

## 1. What was wrong on 2026-12-21

| Fault | Evidence |
|---|---|
| A conversation lives in the page. Rust holds a process id, a folder and a sender | VERIFIED `acp/session.rs:36-46`; N7 |
| A page reload ended the API runner's turns but not the protocol agents, which ran on with nothing to answer them; since S02 it ends the idle and the waiting ones | VERIFIED `lib.rs:282-301` calls `llm::end_requests_of` and never touches `AcpSessions`; they end only at `lib.rs:697` |
| Each conversation costs four threads | N9; VERIFIED `acp/session.rs:74,494,602` (writer, exit watcher, line pump) |
| One panic while the registry's lock is held makes every later call answer `session-registry-poisoned` | VERIFIED `acp/session.rs:105,122,136` |
| State is spread over static locks, with no owner that can be restarted | N10 |
| A process is signalled by its number alone | until S05b; since then only a process key or an uncollected child is signalled (`src-tauri/crates/machine-calls/src/process_key.rs`) |
| Nothing survives the app: every hosted agent ends at quit, crash and update | VERIFIED `lib.rs:691-708` (the exit path ends every conversation at `:697`) |

What was right and is kept: one place refuses new blocking work at exit and gives running work
3 s to finish its rename (VERIFIED `blocking.rs`, `app_shell/act_door.rs`); a Git runner with a deadline
that ends the whole process group on Unix exists (`git/runner.rs:185-248`, through `hardened_git::run_git`, `crates/hardened-git/src/runner.rs:217-293`); the tool server starts with a
cleared environment (VERIFIED `vault-agent/src/vault_agent_tools.rs:282`); one app instance
(VERIFIED `lib.rs:205`).

## 2. Processes

| Process | Holds | Started by | Ends when | Never holds |
|---|---|---|---|---|
| **Page** | drawing, input, the address, view state | the app process | reload, quit | a rule, a fact that is not in a fact sheet, a conversation |
| **App process** | the dispatcher and the door; the hub; the lanes and fact owners; the turn engine; standing work; the open folder | the person | quit, update, crash | anything it could not read again from a file or a source, except the conversations in flight |
| **Agent program of a conversation** | its own work | the engine, through `AgentLink` | its conversation ends; before the keeper: the app process ends | |
| **Tool server** (one per conversation) | nothing between calls | for the built-in agent, the app (`src-tauri/crates/vault-agent/src/vault_agent_tools.rs:280-283`); for an agent program, that program, from the configuration Atlas hands it | its conversation ends | a link to the app other than its turn socket |
| **Keeper** (one per hosted agent; S20, S21) | the agent's pipes or terminal, its wait status, unacknowledged lines, a checkpoint | the door, inside the act that starts the agent | its agent has ended and the result was collected | section 6.2 |
| **Outside agent** | its own work | the person, elsewhere | its own choice | Atlas only observes it |

No other process is added. There is no daemon that runs with no agent, and no process started at
login.

## 3. Actors in the app process

**R-PROC-1. Withdrawn with S08: A query never waits on an actor.** Each fact owner publishes its present as an immutable value; a
query reads the last one published. So a busy, restarting or failed owner still answers at once, and
when it has failed its present says *unknown* (a query never blocks).

| Actor | Owns | Inbox and overflow rule | Lives | If it fails |
|---|---|---|---|---|
| **Act log writer** | the log file | Q10 (256), `Refuse` | the app's life | restarted; the door refuses acts with `cannot-record` while it is down (stop acts: [failure-modes.md](failure-modes.md), "Disk full") |
| **Door** | receipts; one act at a time per target | not an actor: admit, offer and verify run on the caller's task; an act waiting on a card belongs to the card, and from the log step on the act runs on a task the door owns (section 4), so neither ends with its caller. It takes a *claim* on each target (an entry in a table, never a lock held across a wait). A second act on a claimed target waits at most Q32 | | a panic inside one act fails that act as `Unsettled` and releases its claim |
| **Conversation**, one per conversation | the connection, the turn, the open cards, the mandate being enforced | Q10; a prompt or an answer is `Refuse`; the agent's lines are read only as fast as they are folded | from start to end of the conversation | **not restarted** (Q11): it ends as failed, its agent is ended by process key, and the row says "Atlas's conversation code failed" (core spec 14, decision 5) |
| **Supervisor**, one per run (S22) | the run's position in its plan; the report queue, which is a fold of ledger lines ([bot.md](bot.md), 2.2) | Q10, `Refuse` for reports beyond the bound: the task agent's turn tool is told `act-busy` and tries again | from first reservation to closing line | restarted from the plan and the ledger; attempts in flight are found again by their ids, and an id the door answers `InFlight` or `Waiting` is waited for, never spent ([detail/crash-table.md](detail/crash-table.md) 3.1) |
| **Clock of standing work** | the next due time | 1, `Coalesce` | while a standing job is allowed | restarted; what is due is a function of the files |
| **Keeper link**, one per hosted agent | the socket to one keeper; the last acknowledged number | Q10; lines from the keeper are read only as fast as the conversation takes them | while that keeper lives | restarted; it connects and proves again, and the keeper sends from the first unacknowledged number |
| **Page link**, one per window | that window's signal stream and attachments | per stream, Q27 | from page load to the next page load | restarted; the page opens its streams again and starts from the present |

**A fact owner is a value, not an actor.** `machine-facts`, `repository-state` and `agent-facts` each
hold their facts behind one short lock, fold an observation without waiting, and publish the result.
Nothing in them can wait, so an inbox would protect nothing: folding 800 processes takes 28 µs under
the lock and 33 µs through an inbox and a task. A panic while folding leaves that owner empty, and
its topics unknown until each source is read again.

**A lane is not an actor either.** It is one task that owns one source (processes, load, the session
list, session files, file notices, and one per repository for Git) and moves it into each read, so
two reads at once cannot be written (Q26). It has no inbox. A read that fails, passes its deadline
or panics is one miss: the lane rests longer after each, up to Q40, and never gives up.

**The hub is not an actor.** It is a table of slots behind one short lock, written by owners and
read by links ([events.md](events.md) 6). It has no inbox to fill and nothing to restart.

### 3.1 The restart guard

- It starts every actor and watches each one's task. A panic or an early return is a failure.
- **R-PROC-2. A failed actor that restarts at once is started again at most Q11 times in Q11's
  window; past that it is failed for good.** Its topics stay unknown, Settings names the actor and its last error code, and one press
  starts it again. A guard that restarts without limit hides a defect and burns a core.
- **R-PROC-3. Restart means "read again", never "continue from where it was".** This holds because of one rule
  on actors, checked by the inventory test of I11: an actor keeps no state it cannot rebuild from a
  source or a file. Two actors have state a restart cannot rebuild, and each has its own answer: a
  conversation ends as failed; a supervisor is rebuilt from the plan and the ledger.
- A lock is never shared between actors, so no failure can poison another actor's state.

## 4. Deadlines and cancelling

Every function that waits on something outside the app process takes a **budget**: a deadline on the
awake clock (I17) and a cancel handle. A port that can wait cannot be called without one; the lint
of I10 refuses `output()`, `wait()` and a blocking receive with no deadline in service crates.

| Wait | Deadline | When it passes |
|---|---|---|
| a local Git read | Q5 | the process group is ended; the lane counts a miss and rests longer; the fact is "known as of" within its bound, then unknown with the reason `TimedOut` |
| the session list | N32, kept | "no list", never "an empty list" |
| a fetch | declared by the fetch as its `DEADLINE`, counted from the ask; every read under it takes its limit from that one budget | the caller gets `deadline-passed` (class `not-now`); what Git answered by then is kept, so the next ask reads the rest; a late part alone is unknown in an answer that leaves in time ([concurrency.md](concurrency.md), 2.3) |
| an act's *do* step | declared by the act | the step is cancelled where that is safe; the act goes to *settle* |
| an act's *settle* step | declared by the act; ending a process: Q22 | the receipt is `Unsettled` |
| a line to an agent | 45 s today (N31) | not yet started: `Failed (not sent)`. Being written: `Unsettled` |
| the door's claim on a target | Q32 | the act is refused with `act-busy` |
| exit | N33 for work in flight, kept | acts in flight are found `Unsettled` at the next start |

Who cancels what:

| When | Reads (lanes, fetches, streams) | Acts |
|---|---|---|
| the last lease on a topic ends | cancelled; the lane sleeps (Q2) | not touched |
| the page reloads or the window closes | that window's streams and fetches are closed; its leases are dropped | **not cancelled.** An act runs to its receipt, and the page that returns gets the receipt by its request id |
| the person cancels a turn or pauses a run | | a stop act of its own: the engine sends the protocol's cancel, then waits for the turn to end, with a deadline |
| the app is closing | new reads are refused | new acts are refused with `app-closing` (today's `CLOSING`, `blocking.rs:15`); acts in flight get the exit deadline |
| the computer sleeps | deadlines do not run while it sleeps, because they are on the awake clock | the same |

The rule in one line: **a read belongs to whoever is looking; an act belongs to the world it
changes.** Cancelling a half-done removal because a window closed would leave exactly the state the
door exists to prevent.

Two mechanisms make that rule true:

- **An act runs on a task the door owns.** From its log step on, an act is a child of the app's root
  token only, never of its caller. The caller waits for the result; if the caller is gone (a page
  reloaded, a supervisor restarted by the restart guard) the act still reaches its record step. A
  panic inside it is caught at that task's edge and recorded as `Unsettled`.
- **R-PROC-4. A stop never waits in a queue.** Each conversation and each run has a cancel handle beside its
  inbox. Cancel and End set the handle first and write the synced log line second. **End** then
  signals by process key. **Cancel** is asked of the agent: the handle tells the pipe's writer to
  answer every open permission request with the protocol's `cancelled` and to send the protocol's
  cancel, and nobody waits for that write. A turn still open after Q47, because the agent does not
  answer or the writer is stuck on a full pipe, is ended by the signal, and the conversation opens
  again from the agent's own session, as the app does today (`use-acp-session.ts`, `stopTurn`). So a
  stuck agent, a full inbox or a busy actor cannot hold either: an actor blocked writing to a full
  pipe stays in that write until the signal breaks the pipe. Shown, before the engine was dropped (S16), with a
  real child that never reads and a writer stuck on a full pipe: gone within Q22
  in every round, where a stop sent through the inbox never arrived in time
  ([detail/joints.md](detail/joints.md), J6). A protocol used by many notebook front ends puts stop and interrupt on
  a channel of their own for the same reason (SOURCE systems S15).

## 5. What survives what

"Cut" means the turn or attempt ends as *interrupted*. "Resumes" means a new attempt continues from
the plan, the ledger, the branch and the agent's own session id.

| | Outside agent | Conversation today | A conversation in a terminal (S49, S50, S52) | After S22 (attempts resume) | After S20, S21 (keeper) |
|---|---|---|---|---|---|
| Page reload | runs on | an idle or waiting agent is ended (S02), and the conversation is lost | **survives**: the card is still open | survives | survives |
| Last window closed | runs on | on a Mac a turn at work goes on in the hidden page (`closed_window.rs`); elsewhere it ends | ends, after the quit question (core spec 7.7) | cut; a run resumes at the next start | the question becomes "keep or end" (core spec 7.9) |
| Quit | runs on | ends; one still starting is refused, ended by its own start, and waited for (3 s in all) | ends | cut; resumes | survives |
| Crash | runs on | ends; its children may be left | ends; leftovers are offered by the existing cleanup | cut; resumes | survives; reads continue from the first unacknowledged line |
| Update (M9: 73 release tags in 30 days) | runs on | ends | ends; the offer names how many | cut; resumes | survives; the old keeper serves until its agent ends |
| A development rebuild | runs on | ends | ends | cut; resumes | ends: a development build's secret is memory-only (PRIOR E8, core spec 7.9) |
| The keeper crashes | | | | | that one agent is cut; resumes |
| Logout, restart of the Mac | ends | ends | ends | cut; resumes | cut; resumes |

So the answer to "do hosted agents outlive the window": a page reload, always, from S52. A closed
window, a quit, a crash or an update, from S21. A logout or a reboot, never; the run still survives
it, from S22, because what a run needs is in files.

## 6. The keeper

### 6.1 Shape

One keeper process per hosted agent. The door starts it inside the act that starts the agent, as
the leader of its own session, so it does not die with the app. The keeper starts the agent program
as its child, which gives it the agent's wait status at first hand.

Measured cost: the bundled tool server, a larger Rust program, holds M10 resident, so forty keepers
are about 80 MB beside agents of about 0.9 GB each (PRIOR core spec 18.1).

### 6.2 What it owns, and what it never owns

| Owns | Never owns (I12) |
|---|---|
| the agent's pipes, or its terminal and screen model (the terminal track) | a rule of any kind: no judge, no mandate, no fold of hook words, no resolver |
| the agent's process key and, when it ends, its wait status | a file read or write, other than its own lock file and its own log of counts and codes |
| inbound lines the engine has not acknowledged, each with a sequence number (Q18) | anything the engine sent: outbound lines are written and forgotten, because they can hold the person's connector secrets (`acp/session.rs:803-808`) |
| a checkpoint of at most Q29 bytes that it cannot read | a schedule, a timer that starts work, a retry |
| its own socket (mode 0600, in a folder of mode 0700) and its own lock file | the keychain; a network connection; a listening port; a notification |
| its channel secret, for its own life | another agent, or any knowledge that another keeper exists |

Its dependency closure is checked: no `turn-engine`, `standing-work`, `agent-facts`, `tauri`,
keychain or network crate. Its message list is a committed file with no domain word in it.

### 6.3 The wire

Kept from core spec 5.11 and 7.9: one byte for the kind, four for the length, a length over a
ceiling refused before anything is read; proof by a secret that is never sent; every frame locked
with one key per direction and a counter; control messages as JSON, bytes raw; a protocol number
that only rises, fields only added, every list of kinds with an "unknown" member, an unknown request
answered with a code, and a hand-written committed frame for every message of every released number
(PRIOR E7, E8, E19).

| From the app | From the keeper |
|---|---|
| proof and greeting | proof and greeting: wire number, channel, the agent's process key, alive or its wait status, the first unacknowledged number, the checkpoint |
| `write`: bytes for the agent's input | `line`: a sequence number and one inbound line |
| `checkpoint { upto, bytes }`: every line up to `upto` is folded into these bytes, which replace the stored ones; the keeper may drop those lines | `exited`: the wait status, once, and again in every greeting |
| | `written`: the write with this number reached the agent's pipe |
| `end`: close the pipes, then end the agent by the rule of core spec 7.7 | `ended`: how many programs were ended and how many still run |
| (terminal sessions) `resize`, `attach`, `detach` | (terminal sessions) bytes with their position |

**R-PROC-5. One frame acknowledges and checkpoints.** The checkpoint names `upto`, the last line it folds,
and is the only acknowledgement. An engine that restarts takes the stored checkpoint and skips any
redelivered line at or below `upto`, so a death at any moment neither repeats nor loses a line. Two
separate frames, an acknowledgement and a checkpoint, were measured and fail at the moment between
them: folding every redelivered line duplicates some, and acknowledging first loses some. The one
frame was exact under every kill ([detail/joints.md](detail/joints.md), J10).

**R-PROC-6. A keeper never drops a line.** The keeper reads the agent's output only while its unacknowledged lines are under Q18. At
the cap it stops reading; the pipe fills and the agent waits. Nothing is dropped, so there is never
a stretch of the conversation nobody saw. One whole line is always admitted, even if it is larger
than the cap (N21).

**The secret.** One keychain item per install. Each keeper's secret is a keyed hash of that item and
the agent's id, written to the keeper's standard input at start and never stored anywhere else. A
development build keeps its install key in memory only, so its keepers end with it (section 5).

### 6.4 Finding keepers again

1. At start the app lists the sockets in its channel's sessions folder. The line per live hosted
   agent (the one file `local-first.md` already allows) is a cache of what the proving below found:
   it speeds the first paint and is rebuilt when missing.
2. For each socket it connects and runs the proof. The keeper also gives the hash of the mandate it
   holds, so empty app data cannot widen a kept turn: with the mandate gone, the turn is interrupted. **R-PROC-7. A keeper is alive when the proof succeeds, never because a file is there** (core spec
   7.9).
3. The greeting gives the agent's state. The process on the other end of the socket is read from the
   transport (M5) and must be the process the greeting names.
4. No socket, or no proof: the app probes the agent's process key. Gone: the line becomes a row
   "Ended while Atlas was closed", and the attempt is interrupted. Still there: the row says "Running
   without Atlas" and offers End. This End is an ordinary Process act: its target is verified by
   process key as any other.

**R-PROC-8. A process id read from a file is used only to ask whether that process still exists;
a signal is sent only to a process named by the kernel**: the peer of a proven socket, or the
holder of the keeper's lock file (core spec 7.9, "End all agents", kept per keeper).

### 6.5 Rebuilding a conversation after the app restarts

```
 app starts
   │ door reads the act log: "will do" without "did" → receipts Unsettled
   │ connect, proof, greeting                                                         (6.4)
   ▼
 conversation actor is made from the checkpoint:
   the agent's own session id · the id of the open prompt, if any · the ids of requests it was answering
   │ keeper sends every line after the checkpoint's `upto` again, oldest first; a line at or
   │ below `upto` is skipped
   ▼
 for each line
   ├ a notification            → folded; the next checkpoint covers it
   ├ a request from the agent
   │    ├ its act has a "will do" with no result → answered "interrupted"; never run again
   │    └ otherwise                              → judged as any request: allowed, refused, or a card
   └ the answer to the open prompt → the turn ends
   ▼
 history, for the person: the agent's own session load, when the turn has ended
```

- The checkpoint also holds a hash of the turn's mandate as last narrowed, with its revision; the
  mandate itself is in the line per live hosted agent, and each narrowing rewrites both before it
  takes effect (R-TURN-12). **R-PROC-9. The rebuilt actor judges redelivered requests under the
  mandate as last narrowed, narrowed again by today's settings; never wider.** A missing mandate, or
  a hash that does not match, ends the turn as interrupted. The other places a mandate is carried,
  and their tests, are [turn-engine.md](turn-engine.md) 2.3.1.
- **R-PROC-10. The engine writes the checkpoint before it writes a prompt.** A crash between the two leaves
  a prompt Atlas cannot vouch for. That send is `Unsettled` until the agent says anything for it or
  the person cancels; it is never sent again by itself.
- The engine holds back its acknowledgement of the open turn's lines while they are under half of
  Q18, so a short open turn comes back whole after a restart. Past that it acknowledges the oldest
  first. The keeper does not know or care.
- History is the agent's, not the keeper's. The page already loads it this way (VERIFIED
  `src/features/acp-session/model/acp-client.ts:366-368`, `connection/open-session.ts:100-113`,
  `session-updates/session-replay.ts:8`), and Atlas stores no conversation id of its own: it asks
  the agent for its list (`open-session.ts:100`).

**Where this breaks, stated once:**

| Case | What happens | Bound |
|---|---|---|
| The agent is in the middle of a turn when the app returns | text from before the restart that was already acknowledged is not shown; the transcript carries a mark "Atlas restarted here" | until the turn ends and the agent's history is loaded. ASSUMED: a session load during a live turn is not safe; S20 tests it |
| The agent program has no session load | earlier text stays unshown | for the rest of the conversation; the row says so |
| One line larger than the cap | the keeper holds one whole line, up to N21 | 16 MiB for that agent while the app is away |
| The app is away for long | the agent waits at the cap, and may give up by its own timer | then its own failure or exit is what Atlas observes |
| A command the engine ran for the agent | it was the app's child and ended with the app | its request is answered "interrupted" |
| The checkpoint is one step old | section above | `Unsettled`, never a second send |

### 6.6 Life, upgrade and the app that never returns

- **R-PROC-11. A keeper starts only inside a start act, after its log line.** A keeper that fails to start fails that
  act; nothing retries.
- **The app is away.** The keeper holds. It ends nothing, starts nothing and answers nobody. An
  agent with no judge can only wait, and the cap makes that literal.
- **The agent ends.** The keeper keeps the wait status and the unacknowledged lines. When the app
  has acknowledged them, the keeper exits. If no app comes within Q31 it exits
  anyway; the next start then finds no keeper and takes step 4 of 6.4.
- **The app never returns.** Keepers of living agents stay until logout, like any program the person
  started; the next start of Atlas lists every one. No keeper is ever unseen (core spec 7.9).
- **R-PROC-12. A keeper never upgrades and never hands its handles to another program.** It runs the
  code it was born with until its agent ends. The app reads every released wire number (the
  committed frames). At M9's pace of releases this is the property that matters: with no hand-over
  there is no hand-over defect.
- **A wire the app can no longer speak** (a deliberate break, by a record): those agents are listed
  as "running on an older Atlas", can be ended, and cannot be typed to.
- **The keeper crashes.** Its agent's pipes close. The app sees the socket close, probes the agent's
  process key, and the attempt is interrupted. One agent is lost, not forty.
- **A known hazard, unchanged:** macOS charges a child's privacy access to the app at the path it
  was started from, and an update replaces that path (core spec 7.9). It is settled on two
  release-signed betas before S21 ships; if it fails, the keeper is started from a copy that an
  update does not replace, and that goes back to the owner.

## 7. Versions

| Between | Rule |
|---|---|
| Page and app process | one bundle; no negotiation (core spec 5.10) |
| App and a keeper | section 6.3; the app reads every released number |
| App and the tool server it starts | same bundle until hosted agents outlive the app (S21). From then the turn socket's greeting carries the bundle's version; a tool server of another version is answered `tool-changed` (class `changed`) for every call, which the agent reads as an ordinary result, and the conversation says its tools need the agent to be started again. A committed greeting of build n is refused this way by build n+1 |
| Outside agents and the tool server | the public contract in `surface/`; an old server may outlive an update, and the two meet only in vault files |
| Files Atlas writes (act log, the line file, the ledger) | a format number from the first day; fields are added; a reader keeps what it does not know; a file from a newer Atlas is shown as that and never rewritten |

## 8. Why

### 8.1 Which process holds a conversation

The engine's own shape (runners, the judge) is decided in [turn-engine.md](turn-engine.md). This
block decides only the process.

**Problem.** A conversation's state is in a React hook, so a reload loses the card and a bot cannot
run one.

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep today's**: the page holds the conversation | −− a reload orphans the agent (`lib.rs:282-301`) | − four threads each (N9) | ++ | − needs a page | −− a rule shared with agents lives in TypeScript (R6) |
| **B. One actor per conversation in the app process** (chosen first, built and dropped with S16; a conversation in a terminal took its place) | + survives a reload; one judge | ++ no dedicated thread (Q17) | − the largest move (N7), split in five slices against goldens | ++ no window, scripted agent | ++ a runner is one trait |
| **C. Straight to a keeper that holds the whole conversation** | − the judge would live outside the app: consent in a process that outlives it | 0 | −− the keeper before anything is visible | 0 | − |
| **D. A runtime daemon that owns everything; the app is its client** | + survives everything | − a process when no agent runs; a second place for every rule | −− every command crosses a wire | 0 | −− every feature is designed twice |

**Evidence.** Audit finding 1. Core spec 3.8 already decided one engine; `vault-agent/src/llm/agent_turn/` already
runs the API runner's loop in Rust, so two engines stand side by side today. D is what SOURCE runtime S9 describes for a product whose runtime also runs on another machine; Atlas has no such
need, and `forbidden.md` forbids a server.

**What would make us switch.** Goldens showing the Rust client cannot match the page client's
behaviour (then B keeps the page client for that runner one release longer).

### 8.2 How a hosted agent survives the app

**Problem.** The app restarts at every update (M9), crash and rebuild, and each restart ends every
hosted agent, which a run cannot afford.

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep today's**: agents end with the app | − every update cuts every agent, with no way back | ++ | ++ | + | 0 |
| **B. Attempts resume from files, no keeper** | + a cut is recovered; nothing is hidden | + the model work of the cut turn is paid again | + one slice (S22) | ++ kill the app in a test and resume | + |
| **C. One keeper for all agents, or one per build** | − one crash loses every agent; a shared endpoint must be owned, taken over and retired | + one process | − "older keeper beside the current one" states | − two keepers and their retirement need their own tests | − |
| **D. B, then one keeper per hosted agent** (chosen) | ++ a crash loses one agent; no endpoint is ever shared or handed on; a cut still resumes | 0 a few megabytes a keeper (M10, Q30) | 0 S22, then S20 and S21; each ships alone | + one suite runs on the in-process holder and on the keeper | + the engine sees one `AgentLink` either way |
| **E. A daemon started at login** | + | − runs with no agent | −− login items, a second signed program with its own privacy access | − | − |

**Evidence.**
- SOURCE runtime S2: 23 defects in seven review rounds, all on who owns a daemon's endpoint. D
  has no endpoint that changes owner.
- SOURCE runtime S7 and S4: a separate holder lets a window quit, crash or update and attach
  again; the product that does it needs a freeze, buffer, adopt and drain hand-over when its holder
  upgrades. D has no upgrade.
- SOURCE runtime S10 and S25: each attempt at a task is recorded apart, and outcome, attempt and
  liveness are kept apart. That is B, and it is why B comes first.
- SOURCE systems S26, S4: a terminal multiplexer has long kept sessions in a server that outlives
  its clients; an editor reconnects its terminals when a window reloads and starts them again after
  a full restart. A conversation in a terminal (S52) gives Atlas the editor's level; S21 gives it the multiplexer's.
- SOURCE systems S2: one editor's move of work into separate processes touched nearly every
  component and was planned over about three years. That cost is why the keeper holds so little and
  comes last.
- M9: 73 release tags in 30 days. M10: 1.8 to 4.2 MB for a larger Rust program.
- PRIOR E3: a process that holds a terminal takes its program with it when it dies.
- The resume already exists for conversations: `acp-client.ts:366-368`.

**What would make us switch.** A keeper measured well above M10 (then C, one per build, with its
retirement states). Or the walk on two betas failing on privacy access (then the keeper is started
another way, by the owner's decision). Or B alone proving enough in the beta: if cut attempts cost
little, S20 and S21 wait.

### 8.3 What the keeper remembers

**Problem.** After the app restarts the engine has lost its memory, and it must neither leave the
agent waiting for ever nor do anything twice.

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep today's**: nothing is remembered (there is no keeper today; a bare pipe is its equal) | −− lines sent while the app is away are lost; a request among them is never answered | ++ | + | + | + |
| **B. A bounded ring of lines both ways, oldest dropped** | − drops a request the agent waits on; keeps the person's secrets (`acp/session.rs:803-808`); one line can exceed it (N21) | 0 | 0 | − "what was dropped" has many cases | 0 |
| **C. Unacknowledged inbound lines, stop reading at the cap, a small checkpoint, history from the agent** (chosen) | ++ nothing is dropped; nothing secret is kept; an unknown send is `Unsettled` | + Q18, Q29 | 0 | ++ three cases: redelivered notification, redelivered request, open prompt | + the keeper has no domain word |
| **D. The whole transcript on disk** | + | − | −− against "nothing a person or an agent said is on disk" (core spec 7.8) and `local-first.md` | 0 | − |

**Evidence.** N21; `acp/session.rs:803-808`; `acp-client.ts:366-368`. SOURCE runtime S13: a
sleeping pane resumes through the agent's own resume command, the same reliance on the agent's own
history. SOURCE runtime S4: reads stop under pressure and an exit is never dropped.

**What would make us switch.** An agent program Atlas must host that has no session load and whose
earlier text the person must see after a restart. Then the engine, not the keeper, would hold back
acknowledgement of more of the turn, within Q18.

### 8.4 What happens when a part of the app fails

**Problem.** A panic or a stuck read in one part must not take the others with it, and must not be
hidden.

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep today's**: shared static locks, no restart | − a poisoned lock fails every later call (`acp/session.rs:105`); a stuck flag blocks reads for ever (`activity.rs:137-170`) | 0 | ++ | − | − each author chooses (N10) |
| **B. Any panic ends the app** | − one bad session file ends forty agents | ++ | + | + | + |
| **C. Actors under a restart guard with a limit** (chosen) | ++ one part fails; its facts say unknown; the limit shows a defect instead of looping | + | 0 arrives with the first actor that has an inbox, one at a time | ++ a planted panic in each actor, counted restarts | + one pattern |
| **D. Restart for ever** | − hides a defect; burns a core | − | 0 | 0 | + |

**Evidence.** N10, R8. Core spec 14, decision 5 already chose "a panic in one session ends that
session, not the app". SOURCE runtime S26: after three failed starts a breaker stops retries;
Q11 is the same limit for actors.

**What would make us switch.** An actor whose state cannot be rebuilt and cannot be ended cleanly.
None is known; a new one must say which it is before it is built.
