---
title: "Events: what travels, how it is delivered, what is kept"
doc_type: architecture
status: current
area: architecture
date: 2026-12-21
---

# Events: what travels, how it is delivered, what is kept

**In one minute.** Atlas has no event bus and no event log. Five kinds of message travel, and each
has one delivery rule that still holds when a process dies, a source goes silent or a caller repeats
itself.

- An **observation** comes in from a source. It is the only kind that can be lost on the way, so a
  loss is never silent: it becomes a **gap**, and a gap makes the facts it may hide *unknown*.
- A **signal** goes out. It says "this topic changed" with a revision and no content. A consumer
  that misses one loses nothing, because the owner still holds the present.
- A **query** asks an owner for its present. A **fetch** reads something that takes time, under a
  deadline. Neither changes anything.
- An **act** changes something. It passes the door, is safe to repeat, and ends in a receipt.
- A **stream** carries content to one consumer, and never holds more than the consumer has
  acknowledged plus a fixed cap.

Two files are kept: the act log (a record of what Atlas did) and the ledger in the vault (a file,
so it is truth by Atlas's own rule). After a restart nothing is replayed: sources are read again.

Words: [glossary.md](glossary.md). Numbers: [quality-and-budgets.md](quality-and-budgets.md).

**What runs today.** Queries, fetches, cues and acts, through one dispatcher and one door. No signal, topic,
revision or hub exists (S08, refused until a number reopens it), no observation or gap (nothing folds them),
and streams with a bound: of Work's tasks (`task_asks`, `task_talk`) of the pages in its browser tabs (`web_pages`) and of how many sessions wait (`waiting_agents`). An act's offer is its request id, its answers are kept in memory for ten
minutes, and after a restart a line without an ending is told in Needs you
([acts.md](acts.md), section 4): what this file says of receipts, `Unsettled` and an owner that settles an act
is the plan beyond that.

## 1. What was wrong on 2026-12-21

| Fault | Evidence |
|---|---|
| There is no stated rule for what travels. Seven event names and eleven kinds of channel were each added by one feature | N20. VERIFIED: the names are constants at `acp/runtime.rs:114`, `app_shell/deep_link.rs:20`, `agent-harness/src/harness_improve/contract.rs:14`, `source-library/src/library/dropped.rs:21`, `vault-search/src/index.rs:138`, `vault-search/src/vectors.rs:30`, and `vault-changed` at `granted-vault/src/watch.rs:284` |
| Facts are pulled by page timers instead of announced | N6, N17 |
| A stream to the page has no bound. A message over 8,192 bytes waits in a map with no size limit until the page fetches it, and `send` does not wait | VERIFIED `tauri-2.11.6/src/ipc/channel.rs:37,48,71,326` (the same code at `tauri-2.13.1`: `:36,47,87,458`) |
| A conversation pumps every line of the agent into that map, unasked, and a line may be 16 MiB | VERIFIED `acp/session.rs:595-631` (the send is `:617`); N21 |
| A send that timed out is reported as failed while it may still arrive | VERIFIED `acp/session.rs:216-218` answers `write-timeout`; the writer skips only a line it has not started (`:63`) and may be inside `write_all` for this one (`:66-70`) |
| Three logs of acts with three shapes | N12; the app's own became one with S10 and S11 |
| A conversation's open card exists only in the page, so a reload loses the edge | VERIFIED `src/shared/lib/agent-chat/chat-waits.ts:13-17` ("A conversation's session lives inside its screen") |

What was right and is kept: a write names the version it was shown (`expected_mtime`,
`patch_concept(expected_revision)`); cleanup's log wrote one line before an act and one after,
as the act log does now; the folder watcher answers a burst it cannot follow
with a `reset` instead of a partial list (`.claude/rules/surfaces.md`, "Folder watch").

## 2. The five kinds

| Kind | Direction | Carries | May it be lost? | May it arrive twice? |
|---|---|---|---|---|
| **Observation** | a source → its lane → a fact owner | one statement about one thing at one time | yes, by the source. A loss is declared as a gap (I16) | yes. The owner's fold gives the same result (section 4) |
| **Signal** | a fact owner → every subscriber | a topic and a revision (I7, Q8) | yes, and it does not matter: the newest revision replaces older ones | yes; the same revision is ignored |
| **Query**, **fetch** | a caller → the dispatcher → an owner or a read port | typed input and output | the caller sees a failure or a timeout and may ask again | yes; they change nothing |
| **Act** | a caller → the dispatcher → the door | typed input, a request id | the caller sees a failure, or a receipt | yes. The request id returns the first receipt (section 5) |
| **Stream item** | an owner → one attachment | content: terminal bytes, a conversation's turn items, a folder's rows | no. An item is a body or, when it is larger than Q27, a marker whose body the page reads by a fetch. If the consumer falls behind, the stream stops and resumes from the last acknowledged position, or from a snapshot when the owner no longer holds it | no; items carry a position |

A query and a fetch differ only in whether they wait. A **query** reads an owner's present,
never blocks and needs no thread rule. A **fetch** (Git history, a change list, a note's text, audit
lines, the ledger) has a deadline, a ceiling per page and newest-wins cancellation, and runs on the
blocking pool.

### 2.1 The rule under all five: levels, not edges

An *edge* is a moment: a card was raised, a process ended, a file changed. A *level* is what is true
now: a card is open, the process is gone, the worktree is dirty. **An edge is kept as a level by its
owner until it is consumed, or its loss is declared as a gap** (I16). Every consumer then works from
levels, so a missed message can make it late and can never make it wrong.

| Edge | The level that holds it | Its owner |
|---|---|---|
| a card was raised | the conversation's open cards | the conversation's owner in the turn engine |
| a task agent reported | the report queue | the run's supervisor |
| a process ended | the agent's life, with its exit proof | `agent-facts` |
| a file changed | the worktree's dirty mark | `repository-state` |
| a hook word arrived | the session's open reasons | the terminal session's fold |
| an act finished | its receipt | the door |
| an install link was pressed | the link Rust keeps until the page asks | the shell (VERIFIED `surfaces.md`, "Install link": "which Rust keeps until the page asks") |

Today's counter-example is the card: it lives in a React hook, so the page that reloads has lost it
and the agent waits for an answer nobody can give (audit finding 1).

## 3. Delivery, message by message

"At most once" means it may be lost and is never repeated. "At least once" means it may be repeated
and is never lost while both ends live.

| Message | From → to | Delivery | Order | Where idempotence comes from | When the receiver is slow or gone |
|---|---|---|---|---|---|
| Process full read | process lane → `machine-facts`, `agent-facts` | at most once | newest wins | a full read replaces the last one | the inbox keeps only the newest (`Coalesce`) |
| Exit notice | the kernel → process lane → owner | at most once, pushed (M4) | none needed | "ended" is set once and never unset for a process key | the inbox must not lose it: on overflow the lane sends a gap and the next full read settles each tracked key |
| File notice | the watcher → Git lane | at most once; the watcher may drop | none | a dirty mark is a set | a dropped batch is a gap: every worktree of that repository is marked dirty |
| Session-file record | session lane → `agent-facts` | exactly once per byte range, by the tail cursor (VERIFIED `tail.rs:15-25`: offset and file identity) | file order | the cursor never re-reads a whole line | a tail that skipped bytes says so (`tail.rs:32-34`), which is a gap |
| Session list | session-list lane → `agent-facts` | at most once | newest wins | a list replaces the last one | a read that fails or times out is "no list", never "an empty list" |
| Hook word | notice helper → the fold | at most once; two words may swap (core spec 7.6) | none promised | reasons are a set; counts are corrected by a level source ([state-and-recovery.md](state-and-recovery.md) 5) | an unknown word is ignored and counted |
| Engine status | a conversation's actor → `agent-facts` | at least once, in process | actor order | each carries the conversation's own counter | the inbox keeps the newest status per conversation (`Coalesce`) |
| Signal | owner → hub → subscriber | at most once per revision; coalesced | revisions only rise | a revision not newer than the one seen is ignored | the hub keeps one slot per topic per subscriber (section 6) |
| Query reply (fact sheet) | owner → caller | once per ask | the reply names the revisions it was built from | a reply older than what the caller has seen is dropped | the caller's ask fails; nothing is queued |
| Act | caller → door | at least once from the caller, **effectively once** | per target: one act at a time | the request id and the receipt; the target verified again; the "will do" line | the door answers `act-busy`; it never queues an act |
| Stream item | owner → attachment | exactly once while the attachment lives, by position | stream order | positions | past Q27 unacknowledged the stream stops; on catch-up it resumes from the last acknowledged position, or from a snapshot when the owner no longer holds it |
| Keeper line | keeper → engine | at least once, by sequence number | sequence order | the engine ignores a number it has acknowledged | the keeper stops reading the agent at Q18; nothing is dropped ([processes.md](processes.md) 6) |
| Act-log line | door → the log's writer | exactly once per step, flushed before the effect (I6) | file order | "will do" and "did" share the request id | the writer's inbox is full: the door answers `act-busy`. The file cannot be written: [failure-modes.md](failure-modes.md), "Disk full" |
| Ledger line | supervisor → the vault | exactly once per reservation | file order | a reservation names the job and its due time (core spec 8.2), so one due time cannot run twice | a failed write stops the run before anything is sent |

**R-EVT-1. Withdrawn with S16: an exit notice is never lost: whoever tells it waits for room, and a program whose
teller is gone counts as ended.** It was a rule of the queue between a program's pipe and its conversation, and no such
queue is left. A lane that is told of exits would send a gap on overflow; the first that is built brings this back.
**R-EVT-2. A session list that fails or times out is "no list", never an empty list.** *Held by.*
The lane's result type and a suite.


## 4. Observations and gaps

A lane stamps each observation with the awake clock and the wall clock as it arrives (I17). An owner
folds it into its present. Three rules make the fold safe:

1. **R-EVT-3. Withdrawn until an owner folds observations: The same observation twice gives the same present.** Reasons, dirty marks and tracked keys are
   sets; full reads and lists replace.
2. **R-EVT-4. Withdrawn until an owner folds observations: Two observations a few milliseconds apart give the same present in either order**, except for
   pairs on a committed list with the reason each cannot swap (core spec 3.7 already keeps this list
   for hook words; it becomes the resolver's).
3. **A lost observation gives the same present or unknown, never another definite value.** This is
   the test of I16: every script of the fleet fixture is run again with each single observation
   removed.

A **gap** is the observation a lane sends when it cannot vouch for a stretch. Its kinds are the three reasons of the one list in [state-and-recovery.md](state-and-recovery.md), section 4, that a lane can raise; the others are set by an owner or the door, never sent. `TimedOut` and `Restarted` are among those: a late read is a miss that the owner judges by age ([facts.md](facts.md), section 2.2), and an owner that starts again knows it itself. A wake is not
a gap: it makes facts "known as of" for at most one pace of their source (section 7.2 there):

| Gap | Raised by | What becomes unknown, and until when |
|---|---|---|
| `Overflow` | an inbox with the `Gap` rule dropped something | the facts fed by that source, until its next level read |
| `Skipped` | a tail read began past unread bytes | whether a step is open, until a later record closes the question |
| `SwitchedOff` | the person turned a read off in Settings | that source's facts, for as long as it is off |

**R-EVT-5. Withdrawn until a lane has an inbox: A lane raises only these three gaps; a wake is not a gap.**
The lanes that are built raise none: they answer `Known` with a reason of `Why`, and a wake is none of
those.


Every inbox is made by one constructor that takes its bound and its overflow rule: `Coalesce` (keep
the newest), `Gap` (drop and say so) or `Refuse` (the sender is told `act-busy`). There is no fourth
rule and no unbounded inbox (I10).

## 5. Acts, in the message model

[acts.md](acts.md) owns the door. What matters here is delivery.

- **A caller may repeat itself.** A page retries after a timeout; a supervisor asks again after a
  restart. So every act carries a request id that its caller makes: the page one per press, a run
  one derived from run, task, attempt and step.
- **The door answers a repeated id with the first receipt.** Receipts live in memory (Q12), and the
  act log covers a restart: at start the door reads the log once, and a "will do" line with no
  result line becomes a receipt `Unsettled`.
- **`Unsettled` is a result.** It means Atlas cannot tell whether the effect happened. The door never
  runs such an act again. An observation or the person closes it.
- **R-EVT-6. Withdrawn with S08: A signal announces the result: the owner whose fact the act changed raises its
  revision when it observes the change, never when the act returns.** So a screen redraws from what
  is true. *Would be held by.* The door suite.

## 6. Signals and the hub

The hub is a table, not a queue.

- An owner keeps a revision per topic beside the state it guards, raises it in the same step as the
  change, and tells the hub (core spec 5.5, kept).
- For each subscriber the hub keeps **one slot per topic**: the newest revision not yet handed over.
  A hundred changes to one topic while the subscriber is busy leave one slot. Memory per subscriber
  is the number of topics, never the number of changes.
- **The page** opens one signal stream. It gets the present (every live topic and its revision),
  then frames of changed slots. At most one frame is on its way: the next leaves when the page says
  it took the last one. A page that hangs therefore costs one frame and a full slot table.
- **A run's supervisor** subscribes in process. It sleeps until a slot of its topics fills, then
  reads fact sheets through the same queries as the page. It never polls and makes no model call
  while its report queue is empty (Q20).
- **An agent in a turn** has queries only. A turn tool that waits for a change is a later addition
  and would be a fetch with a deadline.
- **Revisions restart with the app process.** A subscriber's knowledge is tied to its stream: a new
  stream starts from the present and the old numbers are forgotten.

**R-EVT-7. Withdrawn with S08: An owner raises a topic's revision in the same step as the change; revisions only rise,
and one not newer than the one seen is ignored.** *Would be held by.* The owner's type and a suite.
**R-EVT-8. Withdrawn with S08: The hub keeps one slot per topic per subscriber, and at most one frame is on its way to a
page.** *Would be held by.* A suite: a hundred changes while the subscriber is busy leave one slot.


## 7. Back-pressure, channel by channel

Nothing in Atlas waits without a bound for a slower party.

| Channel | Bound | When full |
|---|---|---|
| an actor's inbox | Q10 | by its declared rule: an observation coalesces or becomes a gap; an act is refused with `act-busy` |
| a lane | one read in flight (Q26) | a due read is skipped and counted |
| the hub, per subscriber | one slot per topic; one frame on its way | newer revisions replace older ones |
| a stream to the page | Q27 unacknowledged | the stream stops; on catch-up it resumes from the last acknowledged position, or from a snapshot when the owner no longer holds it |
| a keeper's buffer | Q18 | the keeper stops reading the agent; the agent waits |
| the queue to an agent's input | 16 lines today (VERIFIED `acp/session.rs:30`) | the act is refused with `act-busy`; a line already being written when its deadline passes is `Unsettled`, never "failed" |
| the act log's writer | Q10 | the door refuses with `act-busy` |
| the blocking pool | a fixed number of workers and a fixed queue ([concurrency.md](concurrency.md)) | a fetch waits for a slot until its deadline and is told `deadline-passed`; a lane's read is skipped |
| Git processes | Q4 | dirty worktrees wait as a set, so a worktree is listed once however long it waits |
| system notifications | one per agent per reason | a newer state replaces one not yet shown |

**As built, a stream** (`src-tauri/crates/actor-kit/src/stream.rs`). Its owner folds each item into the
present and keeps the newest items, at most four times Q27 for all readers together. Each attachment is sent
to by its own task, so publishing sends nothing and waits for nobody. A snapshot is sent only when nothing is
on its way. A marker takes the whole window, and stands for a snapshot over the cap as for an item: the page
reads its body in parts of at most Q27, asked under the stream's own name, and Atlas holds that one body until
it is acknowledged. So a stopped page costs its window and at most one body, and a window may hold 32 streams
open; one more is refused as `atlas-defect`. An owner that is dropped ends its stream only after each attachment
has been told what was published, and has acknowledged a body it was reading. A `fold` that panics ends the stream
at once: its present is not whole, and nobody is told it.

**R-EVT-9. Withdrawn with S16: a line being written to an agent when its deadline passes is `Unsettled`, never
"failed".** No act writes a line to an agent any more.


## 8. What is kept on disk, and why it is not a second store

| File | Where | What it is | Read when | Why it is not a second truth |
|---|---|---|---|---|
| **Act log** | app data, one file (Q13) | a record: one line before each act, one after | by the person, in the record view; and once at start, to find acts with no result | no fact about the world is ever answered from it. Only `act-door` reads it |
| **Ledger** | the vault, `.ontology-atlas/` | a file of the vault: what standing jobs reserved and did | by the supervisor, to know what is due and what was reserved | it is a vault file, so it is the truth by Atlas's own rule (`surfaces.md`, "Only the vault is shared") |
| **A line per live hosted agent** | app data | which worktrees have a hosted agent now | at start, to find keepers and to say what stopped | already one of the things `local-first.md` lets Atlas keep; a cache, for display only: keepers are found from their sockets |
| Consent and settings | app data, keychain | the person's choices | always | choices are not facts about the world |

**R-EVT-10. Only the record reader and the door's start step open the act log; no fact about the
world is answered from it.** *Held by.* Review: the module that reads it is private to `act-door`.


**Nothing else is written.** There is no log of observations and no stored status.

- *Privacy.* What Atlas reads of a session's steps "stays in memory, never on disk" (record
  `a4745bcf`).
- *It would not be needed.* Every source can be read again: the process table, Git, the session
  files (which the agent tool keeps), the keeper. After a restart Atlas reads them. What cannot be read again (a hook word that already passed) is lost; the status is `Unknown(Restarted)` until a level source speaks.
- *It would be a second store.* A log that state is rebuilt from needs replay, trimming and format
  upgrades, and can disagree with the files. A start with empty app data must
  give the same facts (I11).

## 9. Where the core spec's parts went

| Core spec | Here |
|---|---|
| Signal, topic, revision (5.2, 5.5) | kept as written; added: one slot per topic per subscriber, one frame on its way |
| "Every stream starts with the present and then carries changes. No event log; nothing is replayed" (principle 5) | kept; section 8 says what is on disk instead |
| Fact sheet (5.6) | the reply to a query |
| Collection stream, byte stream (5.6) | streams, all bounded by acknowledgement (the core spec bounded only terminal bytes) |
| Paged read, document read (5.6) | fetches |
| `Calls::Independent` (5.4) | queries |
| `Calls::NewestWins` (5.4) | every fetch |
| `Calls::InOrder` (5.4): the page sends the next call when the last one resolved | kept for one page; with two windows the order is made by the receiving actor's inbox, which is the only place two senders meet |
| Command (0, 5.3) | split into query, fetch and act; a command that needs the window is a shell command |

The seven event names (N20), which stand on `named_events` of `shrinking-lists.toml`, and what each becomes if
S08 is opened again:

| Name | Becomes |
|---|---|
| `vault-changed`, `vault-index-updated`, `vault-vectors-status`, `harness-improve-changed` | topics, each with a revision, as its domain joins the hub |
| `install-link-waiting` | a topic; the link itself is already a level Rust keeps |
| `source-drop`, `agent-install://progress` | streams for one surface (core spec 5.5 already says so) |

## 10. Two sequences

**A read.** A worktree changes while Running is visible.

```
 editor        watcher     Git lane        repository-state     hub         page        lease table
   │ save        │            │                  │               │           │ lease renewed ─►│
   ├────────────►│ notice     │                  │               │           │                 │
   │             ├───────────►│ mark dirty       │               │           │                 │
   │             │            ├──────────────────────── wanted? (lease alive, pace ok) ──────►│
   │             │            │ git status, deadline Q5, one of at most 4 (Q4)                 │
   │             │            ├─ observation ───►│ fold; changed? │           │                 │
   │             │            │                  ├─ rev 41 ─────►│ slot      │                 │
   │             │            │                  │               ├─ frame ──►│                 │
   │             │            │                  │◄──────── query worktrees ─┤                 │
   │             │            │                  ├─ fact sheet, built from rev 41 ────────────►│ redraw one row
   │             │            │                  │               │◄─ took ───┤                 │
```

If Git does not answer within Q5, its process group is ended, the lane counts a miss, the
worktree's Git facts become unknown, and the row says so. Nothing else on the screen waits.

**An act.** A person ends a leftover process.

```
 page                dispatcher / door                    machine-facts         act log        kernel
   │ offer(end, key)  │ admit: caller = this window          │                    │              │
   ├─────────────────►│ offer: target P (process key), id 7  │                    │              │
   │◄─ offer 7 ───────┤                                      │                    │              │
   │ perform(7, req A)│ verify: one fresh read (asks owner) ─►│ P is still P       │              │
   ├─────────────────►│ log "will end P", req A ────────────────────────────────►│ flushed      │
   │                  │ do: exit notice registered, then signal ────────────────────────────────►│
   │                  │ settle: wait for the notice, at most Q22                                  │
   │                  │◄──────────────────────────────────── exit notice for P ──────────────────┤
   │                  │ record "ended P", req A ─────────────────────────────────►│              │
   │◄─ receipt: Done ─┤                                      │ life: ended, rev 9 ─► hub ─► page │
```

If the notice does not come within Q22 the receipt is `Unsettled`, the row says "signalled; still
running or cannot tell", and nothing is signalled again. If the app dies after the log line, the
next start makes the same receipt from the log and reads P once ([failure-modes.md](failure-modes.md),
"The app process crashes").

## 11. Why

### 11.1 A bus, a log, or signals over levels

**Problem.** A change has to reach the page, a run and later a keeper's mirror, and stay correct
when any of them is slow, restarts or misses a message.

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep today's**: page timers pull; each feature adds its own event name or channel | − a reload loses a card; a slow page grows the app without bound | − N17 calls an idle minute | ++ nothing changes | − needs a page to drive it | −− each feature invents its delivery; 9 to about 20 files a read (N15) |
| **B. One bus that carries content**: owners publish typed events, each subscriber has a queue | −− a full queue must drop an edge or grow; a subscriber that restarts needs a rejoin rule; content can leak to a log | − a queue per subscriber, sized for the burst | − every consumer is rewritten against events | 0 order and loss need their own tests per subscriber | + one way to publish |
| **C. An event log that state is rebuilt from** | + a crash replays | −− disk writes for every observation; replay time grows with the log | −− every owner rewritten as a fold over the log; format upgrades for ever | + replay is testable | − every feature must design its events and their upgrade |
| **D. Signals over owned levels, observations with gaps, acts with receipts** (chosen) | ++ a lost message makes a consumer late, never wrong; unknown where a source lost something | ++ one slot per topic; zero while nothing changes (Q1, Q2) | + owners and the hub arrive slice by slice (S04 to S09); old commands keep working | ++ counting sources, a test clock, drop-one-observation runs | ++ a new fact is a fold and a topic line; delivery is not redesigned |

**Evidence.**
- C breaks two rules that are already decided: no second canonical store (`local-first.md`), and
  session steps kept in memory only (record `a4745bcf`).
- B's weak point exists in the code today. The one queue that carries content to the page has no
  bound (VERIFIED `tauri-2.11.6/src/ipc/channel.rs:48,71`) and carries lines of up to 16 MiB (N21).
- D is what the repository already chose where it had to be right: the watcher's `reset`
  (`surfaces.md`), the tail's `skipped` (`tail.rs:32-34`), "an ask finding it held answers `None`"
  (`agent_sessions.rs:131-133`), and the core spec's principles 4, 5 and 9.
- SOURCE runtime S14: a window subscribes to the smallest part it needs and writers mark which
  ids changed, held at scale by a ratchet. Atlas's page today asks again on timers whether or not
  anything changed (N17); a revision per topic lets it ask only for its part. SOURCE runtime S10 and S24: a coordinator that ends its turn and is
  woken by the runtime; our supervisor sleeping on a slot is the same idea in our own shape, so a run with nothing to do
calls no model (J9).
- SOURCE styles S2: "event-driven" names four different patterns. Atlas uses the first,
  notification, whose known cost is that the overall flow is not visible in the code. That is why
  ordered work goes through one supervisor ([bot.md](bot.md)) and never through a chain of signals.
- SOURCE styles S26: the runtime's own broadcast channel drops the oldest events for a slow
  receiver and tells it how many it lost. A gap is that honesty made a rule for every inbox.
- SOURCE styles S28: the framework's events are one-way and not acknowledged, while a command
  returns a result. So nothing that must arrive is sent as a bare event.
- SOURCE styles S4, S30: a log that state is rebuilt from needs fenced side effects, snapshots and
  schema upgrades; a study of 19 such systems lists five standing difficulties. Those costs are why
  an event log lost here: every owner would become a fold over the log and every format change an
  upgrade, while in Atlas the files and the sources are already the truth.
- SOURCE systems S22: one agent toolkit did rebuild its conversation state as an append-only log and
  measured it (0.20 ms to store an event, 4.1 ms to replay a conversation). For Atlas that log
  already exists: it is the agent program's own session file, so a copy would be a second one.
- PRIOR core spec 5.5: one signal is 66 bytes (E21); forty busy sessions make 3 to 32 words a second
  (E4), so coalescing is about correctness under a stuck subscriber, not about load.

**Why D wins.** It is the only one where the failure column needs no per-consumer design. The
others move the hard part (what happens when I miss one) to every subscriber, which is exactly the
part a coding agent adding a feature would get wrong.

**What would make us switch.** One real consumer that needs an edge its owner cannot keep as a level
(then that edge gets a bounded stream of its own, not a bus). Or a fact whose owner cannot rebuild
it from any source after a restart (then that fact gets a file in the vault, by a record).

### 11.2 What is kept on disk

**Problem.** After a crash Atlas must not repeat an act whose result it does not know, and must not
keep anything that could disagree with the person's files.

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep the three logs of then**, none read back | − a crash between "will do" and the effect leaves no trace the app uses | 0 | ++ | 0 | − each act invents its log (N12) |
| **B. Nothing on disk** | −− a run that restarts asks again and the act runs twice | ++ | + | + | + |
| **C. A database of acts, runs and status** | + everything recoverable | − a store to migrate and repair | −− new dependency, new canonical store, against `local-first.md` | 0 | − |
| **D. One act log read once at start, and the vault's ledger for runs** (chosen; the log is built) | ++ an unknown result becomes `Unsettled` and is never repeated | + one file trimmed to Q13 | + cleanup's log had this shape already | ++ kill the door after the log line in a test; the next start must not repeat | + the door writes the lines; an act's author writes none |

**Evidence.** Cleanup already wrote one line before and one after. The ledger
already reserves a due time before anything is sent (record `0e82da66`; core spec 8.2). Receipts kept
only in memory (Q12) do not survive the crash they are needed for. SOURCE runtime S2, S25 and S34 state the same rule from another product: a stop or a delivery counts once it can be
shown, and a send that is not settled is not sent again.

**What would make us switch.** A start that takes measurably long because of the log scan (it is
bounded by Q13). Or an act whose "did it happen" cannot be read back from the world at all; such an
act would need its own record before it is built.

### 11.3 What a full queue does

**Problem.** Every queue fills one day; what happens then decides whether the app grows, stalls or
tells a lie.

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep today's**: 31 unbounded channels (N10), one global flag, a transport map with no bound | −− memory grows with a stuck page; one stuck read blocks a kind of read for the app's life (`worktree-files/src/activity.rs:47,137,170`) | − | ++ | − | − each author chooses |
| **B. Bounded, and the sender waits** | − one slow actor stalls its senders, and a cycle of two is a deadlock | + | 0 | 0 | 0 |
| **C. Bounded, and the oldest is dropped silently** | −− a dropped edge is a wrong status with no trace | + | 0 | − nothing to assert | + |
| **D. Bounded, with one of three declared rules: coalesce, gap, refuse** (chosen) | ++ a drop is visible as unknown; an act is never queued behind a stall | + | 0 the constructor replaces channel calls as code moves (R8) | ++ fill each inbox in a test and assert its rule | ++ the rule is an argument the author cannot leave out |

**Evidence.** N10 and R8 for today's counts. `activity.rs:137` sets a flag that `:170` clears with
no guard between them, and `git_read.rs:23-28` has no deadline, so one hung Git read makes every
later activity read answer `None`. SOURCE runtime S4: a bounded queue and a writer per session,
reads that stop under pressure, and an exit that is never dropped.

**What would make us switch.** An observation that is too costly to re-read after a gap. It would
get a larger bound, stated in the budgets table, never an unbounded one.
