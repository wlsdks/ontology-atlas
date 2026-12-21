---
title: Atlas architecture
doc_type: architecture
status: draft
area: architecture
date: 2026-12-21
---

# Atlas architecture

This package is the structure of Atlas as one service: the Rust app process, the programs beside it
(the tool server, the keeper), the page's side of the joint to Rust, and the rules that hold them
together. The page's own layout (routes, its layers, the URL, languages) is
[docs/ARCHITECTURE.md](../ARCHITECTURE.md), which points here for everything below the page. It replaces
[the core architecture spec of 2026-12-01](../specs/2026-12-01-atlas-core-architecture.md);
section 6 below says where each part of that spec went.

## 1. In one minute

**Why it exists.** Atlas is becoming an AI development environment with a control tower: it sees and
manages every agent, every worktree and the computer, and later runs bots that hand work to agents.
Until now it had no stated structure below the page, so each feature wired itself from the page down to a
system call. The first aim of this structure is that **adding an AI operation is one small, typed,
tested addition behind one seam**, which a coding agent can make correctly without holding the whole
system in its head. The second is that it stays **solid**: every rule below is held by a type, a lint
or a test, and every way it can fail is written down.

**The structure, in eight points.**

1. **Five kinds of message, and no event bus.** An *observation* is what a source tells an owner.
   A *signal* says "this topic changed" and carries no content. A *query* (or a *fetch*, when the
   read must wait) asks and changes nothing. An *act* changes something. A *stream item* carries
   content to one attachment. ([events.md](events.md))
2. **One catalogue.** Every query, act, topic and stream is declared once, in Rust, with its types
   and its authority. The page's types, the turn tools' schemas and the documentation are generated
   from it. ([ai-extension.md](ai-extension.md))
3. **One owner per fact.** A source such as the process table or Git is read by one lane, one read
   at a time, only while a lease says someone needs it. Owners push signals; the page polls nothing.
   ([facts.md](facts.md))
4. **One dispatcher, and a door for acts.** Every caller's request enters one function. A query is
   answered at once. An act passes the door's seven steps: admit the caller, offer the exact targets,
   verify them again, log, do, settle by observing the effect, record. An act whose result cannot
   be known is *unsettled*, and Atlas never repeats it. ([acts.md](acts.md))
5. **One turn engine.** Every conversation with an agent runs in Rust, under a mandate, with one
   judge for permission requests. ([turn-engine.md](turn-engine.md))
6. **One resolver for status.** Hooks, session files, the engine and the process table are sources;
   one pure function decides what Atlas says, and "cannot tell" is a value.
   ([state-and-recovery.md](state-and-recovery.md))
7. **One pattern for concurrency.** Actors with bounded inboxes, one bounded pool for blocking work,
   a deadline on every wait. ([concurrency.md](concurrency.md))
8. **A thin keeper, later.** Agents first move out of the page into the app process. A run's
   attempts are then made to resume from files. Last, one small separate program per hosted agent
   holds its pipes so it outlives a quit, a crash and an update. It holds handles and no rules.
   ([processes.md](processes.md))

Nothing here adds a server, a login, a database of truth or third-party plugin code. Files on disk
stay the truth; the app process holds only what it can rebuild.

**What kind of architecture this is.** No single named style fits a desktop app that hosts and runs agents, so this is a combination, and each part is used only where it pays:

| Part | Style | Where |
|---|---|---|
| the outer shape | one program of crates with checked boundaries (a modular monolith) | [layers.md](layers.md) |
| every outside thing: an agent program, a model provider, Git, the process table | ports and adapters | [ai-extension.md](ai-extension.md) |
| everything that lives long | actors under a restart guard | [concurrency.md](concurrency.md), [processes.md](processes.md) |
| every change | one command path with fixed steps | [acts.md](acts.md) |
| telling others that something changed | notification without content; the receiver reads again | [events.md](events.md) |
| long work | one orchestrator in code with a journal in files | [bot.md](bot.md) |

Four well-known styles are left out on purpose: an event log as the store of truth, separate models
for reading and writing, merge-by-CRDT sync, and separate services. The files on disk are already
the truth, one person uses one computer, and Git already merges Markdown (SOURCE styles S3, S7, S12,
S30). The research file `docs/research/2026-12-21-architecture-styles.md` compares all sixteen
styles; the "Why" blocks of this package argue each choice against its alternatives.

**The picture.**

```
 callers      person (page)      agent in a turn        run of a bot        outside agent
                   │               │ turn socket             │ in process        │ stdio
 ──────────────────┼───────────────┼─────────────────────────┼───────────────────┼─────────────
 catalogue    queries · acts · topics · streams: declared once, generated for every caller
                   │               │                         │                   │
 app process   ┌───▼───────────────▼─────────────────────────▼───┐         ┌─────▼──────┐
               │  DISPATCHER  query → answered from an owner      │         │ tool server│
               │  ACT DOOR    admit·offer·verify·log·do·settle    │         │ vault tools│
               └───┬──────────────────────────────────────────┬───┘         └─────┬──────┘
                   │ acts                                      │ record            │
   ┌───────────────▼────────────┐   signals    ┌───────────────▼──┐                │
   │ FACT OWNERS                │─────────────►│ act log          │                │
   │ machine · repository ·     │              └──────────────────┘                │
   │ agents (with the resolver) │◄── observations ── TURN ENGINE ── STANDING WORK  │
   └───────▲────────────────────┘                    conversations   runs, clock   │
           │ one read per beat, under a lease             │ AgentLink              │
 ──────────┼──────────────────────────────────────────────┼────────────────────────┼─────────────
 outside   process table · Git · session files      keeper (later) ─► agent     vault files
```

## 2. The invariants

Seventeen rules. Each is stated here once. Other files refer to it by number. "Held by" names a mechanism, never
prose. The slice that adds each mechanism is in [migration.md](migration.md).

| # | Invariant | Held by |
|---|---|---|
| **I1** | **A fact has one owner.** One module reads a source; everyone else asks the owner | the source's read functions are refused by lint outside the owner's module; ratchet R4 |
| **I2** | **Every act passes the door.** No code changes a file, a process, an agent's input or a consent except inside an act the door runs | an act's code is handed the effect ports of its authority class and nothing else, and a query is handed none; effect functions take proofs only the door can make (I5, I6) and are refused by lint elsewhere; ratchet R5 |
| **I3** | **The transport says who is calling.** A request never names its own caller or authority | `Caller` has no public constructor and no `Deserialize`; only one of three mints can make one, and the root hands each mint to one transport module; a compile-fail test builds one without a mint; a schema test refuses an input with a caller field |
| **I4** | **Unknown is never written as ended, sent or done.** | the types: `Life::Ended` can be built only from an exit proof; a receipt has `Unsettled`; a property test removes each source in turn and checks no status becomes ended |
| **I5** | **A target is verified again just before the effect.** A process is named by its process key, never its id alone | effect functions take `Verified<T>`, which only the door's verify step returns and which cannot be stored |
| **I6** | **Logged before done.** The line that says what will happen is on disk before it happens. One exception (record D7): when the log cannot be written, an act that only stops something may still run as an *unrecorded stop*; it is marked so on screen, and a note line is written when the log returns | effect functions also take `Logged`, which the act log's writer returns after the line is flushed; only the stop acts' code accepts the unrecorded form |
| **I7** | **A signal carries no content.** | the `topics!` macro accepts only id types; a compile-fail test holds a text field |
| **I8** | **Permission rules live once, in Rust.** | one judge function; ratchet R6 to zero; the engine's suite refuses a request outside the mandate with no page running |
| **I9** | **Nothing is read without a lease.** | a lane reads only what the lease table says is wanted, and an architecture test holds that only a lane calls a source; a test with counting sources sees no read after the lease is gone (budget Q2) |
| **I10** | **Every wait has a deadline and every queue a bound.** | the service lint file refuses unbounded channels, thread spawns, blocking in place and waiting on a program without a deadline; ratchet R8 |
| **I11** | **Files are the truth.** App data holds only what can be rebuilt, records of what Atlas did, and consent | an inventory test lists every file the app process can write under app data, each marked rebuildable, record or consent; a test starts with empty app data and gets the same facts, run twice: with nothing alive, and with a live keeper |
| **I12** | **The keeper holds handles, never rules.** | a dependency check on the keeper's closure; its message list is a committed file with no domain word in it |
| **I13** | **Domains meet through a fact, then a composition, then a port.** No service crate depends on another | `family_boundary.rs`, which already fails this edge by name |
| **I14** | **An agent gets no authority the person did not give.** | the authority table: authority class by caller kind, each cell one of a closed set, committed; the table of every act by caller kind is generated from it, and a new act fails the test until its generated row is committed |
| **I15** | **A run's limits are code.** Depth, attempts, ceilings and the breaker are checked by the supervisor and the door, never left to a prompt | a scripted planner that asks for one attempt too many is refused, with no model in the test; a ledger with its failed-attempt lines removed still refuses the fourth attempt, because the counters are kept beside the allowance and not in the ledger |
| **I16** | **An edge is kept as a level, or its loss is declared.** What happened once (a report, a request, an exit) is held by its owner until consumed; a source that may have missed something says so with a gap | the only inbox constructor takes an overflow rule (coalesce, gap or refuse); a property test drops each single observation from each script and checks the status stays equal or becomes unknown, never another definite value |
| **I17** | **Time comes from one clock port, and every age uses the awake clock.** | a lint refuses reading the time outside one module; resolver tests own both clocks |

## 3. Reading order

| If you want to | Read |
|---|---|
| add an operation, an agent program, a model provider or a playbook | [ai-extension.md](ai-extension.md), then the file of the seam it names |
| understand the runtime | [layers.md](layers.md), [events.md](events.md), [processes.md](processes.md) |
| work on reads | [facts.md](facts.md), [state-and-recovery.md](state-and-recovery.md) |
| work on anything that changes the world | [acts.md](acts.md) |
| work on conversations | [turn-engine.md](turn-engine.md) |
| work on bots | [bot.md](bot.md) |
| write concurrent code | [concurrency.md](concurrency.md) |
| know a number, a budget or a gate | [quality-and-budgets.md](quality-and-budgets.md), the only home of numbers |
| know what breaks and what the person sees | [failure-modes.md](failure-modes.md) |
| know what is not proven | [assumptions-and-risks.md](assumptions-and-risks.md) |
| plan the work | [migration.md](migration.md), [decisions.md](decisions.md) |
| look up a word | [glossary.md](glossary.md) |

## 4. Who decides what

No two files decide the same question.

| Question | Decided in |
|---|---|
| Words | glossary.md |
| Crates, layers, who may depend on whom | layers.md |
| Message kinds, delivery, what is persisted | events.md |
| Processes, actors, restart, the keeper, upgrade | processes.md |
| Who reads what, when, and how it reaches a consumer | facts.md |
| The dispatcher; how anything is changed, by whom, with what record | acts.md |
| Conversations, runners, permission | turn-engine.md |
| Status, unknown, recovery after restart, sleep and reuse | state-and-recovery.md |
| Threads, tasks, locks, deadlines, queues | concurrency.md |
| The catalogue and what is generated from it; how an operation, an agent program, a model provider or a playbook is added; what must only grow | ai-extension.md |
| Runs, plans, the supervisor, what stays human | bot.md |
| Numbers, budgets, ratchets, gates | quality-and-budgets.md |
| What happens in each failure; why an act with an unknown result is never repeated; how failures are tested | failure-modes.md (for the rest it decides nothing: it walks the other files' rules) |
| Order of work | migration.md |
| Records, sources | decisions.md |
| What is not proven; risks accepted on purpose | assumptions-and-risks.md |

## 5. How each choice is argued

Every decision in this package has a **Why** block with five parts: the problem in one sentence; the
alternatives, one of them always "keep today's"; a matrix on five fixed criteria; the evidence, each
item marked as [glossary.md](glossary.md) defines; and what would make us switch.

The five criteria, always in this order:

| Criterion | The question |
|---|---|
| **Failure** | is it still correct when a process dies, a source is silent, or a caller repeats itself? |
| **Cost** | memory, CPU and energy, idle and at the fleet fixture |
| **Migration** | how much of today's code changes at once, and can each step ship alone? |
| **Test** | can it be tested with no window, no real agent and no real clock? |
| **Speed** | how many files and ideas does the next feature touch? |

Marks in a matrix: `++` clearly best, `+` good, `0` neutral, `−` a cost, `−−` disqualifying.

## 6. Where the 2026-12-01 core spec went

The core spec's status becomes `superseded` when this package lands. Its experiments (E1 to E25)
stay evidence and are cited as PRIOR.

| Core spec section | Now |
|---|---|
| 0 Words | glossary.md; "table of names" is the catalogue, "hosted session" is a terminal session, "terminal keeper" is the keeper |
| 1 Answers, 2 Principles | this file; the nine principles are invariants I1, I2, I4, I7, I13, I16 and the rules of events.md and processes.md. Principle 3 (a thing lives in the process whose lifetime it needs) is processes.md |
| 3.1 to 3.6 Crate kinds, domains, ids | layers.md, unchanged except: service crates are named, `machine-calls` joins the foundation, the Machine domain gets an owner |
| 3.7 Status of a terminal session | the fold from hook words stays in [the Workshop terminals spec](../specs/2026-12-01-workshop-terminals.md); it becomes one source of the resolver in state-and-recovery.md |
| 3.8 Conversations | turn-engine.md |
| 3.9 Layer 2 | layers.md, unchanged |
| 4 Process model | processes.md. **Changed:** the keeper also holds conversations' pipes, and comes before bots |
| 5.1 to 5.7 Contract, signals, roads, generated types | events.md and ai-extension.md. **Changed:** acts are told apart from queries and pass the door |
| 5.8 Doors (here: transports) | acts.md. **Changed:** the turn socket is a new transport; "no agent can start a session" becomes "only inside a mandate a person allowed" |
| 5.9 Slug, lint and port | acts.md; the exception slug stays |
| 5.10 Versions | processes.md |
| 5.11 Should Atlas use RPC | acts.md. **Overturned:** a second caller exists, and a dispatcher in front of the handler list costs none of what 5.11 feared, because command names and their JSON do not change |
| 6 Page architecture | the page's side of the joint (one client, generated types, one reply, what the page may hold) is [detail/page-joint.md](detail/page-joint.md); the page's own layout stays in `docs/ARCHITECTURE.md`. One package, so a seam is decided once on both sides |
| 7 Workshop terminals | [the Workshop terminals spec](../specs/2026-12-01-workshop-terminals.md) owns it. Its keeper design (7.9) is processes.md |
| 8 Bots | bot.md. **Changed:** a run can hand tasks to agents in worktrees |
| 9 Testing | quality-and-budgets.md |
| 10 Change over years | ai-extension.md |
| 11 Order of work | migration.md. **Changed:** the order starts from the audit's fixes and the tower, not from terminals |
| 12 Rejected | the Why blocks of each file |
| 13 Risks, 16 Assumed | assumptions-and-risks.md |
| 14 Decisions | decisions.md |
| 15 License and clean-room | decisions.md |
| 17 How this was checked | section 7 below |
| 18 Resources, 19 Quality attributes | quality-and-budgets.md |

## 7. How this was made, and its limits

- Written on 2026-12-21 by three architects in discussion, from the repository at `7cfd84fb46`, the
  audit of the same day, the core spec and its records, and three research files of the same day in
  `docs/research/`: on one open-source agent workspace (key `runtime`), on architecture styles (key
  `styles`) and on how well-known developer tools are built (key `systems`). A citation reads
  `SOURCE styles S19`. From the first file only claims its citation check marked supported are used.
  Ideas only: no code, names or layout were taken.
- Fourteen measurements were run (M1 to M14). They read the kernel, Git and file sizes, and one
  timed appends to a scratch file; none changed the repository.
- Three architects wrote it in discussion, each with one lens: integration, failure, and extension.
  Where they disagreed, the question was settled by evidence in the repository. Three questions
  were the owner's, and the owner decided them on 2026-12-21 (records D3, D5 and D7).
- This package is a design. No slice is scheduled; work starts only when the owner says so.
- Not done: no code of this package exists; no test was run; Windows and Linux were not looked at;
  the tool server's internals were read only at its dispatch.
- An independent review followed on the same day. What it found and what was done about it is
  section 9. Every assumption is in [assumptions-and-risks.md](assumptions-and-risks.md).

## 8. The detail files

The seventeen files above say what the parts are and why. The files under [detail/](detail/) say
how code is written against them: the one error shape, the wire rules, the page's side, the stores,
start and shutdown, logs, tests. Each closes with its own table of rules, in one row format.

| File | Owns | State |
|---|---|---|
| [detail/errors.md](detail/errors.md) | the one reply, the one outcome, the failure shape, the seven failure classes, who computes a retry, where a panic is caught | finished |
| [detail/persistence.md](detail/persistence.md) | every store Atlas writes: its format number, its write rule, its trim, what reads it back | finished |
| [detail/crash-table.md](detail/crash-table.md) | what the counters, the ledger and the act log each hold after a crash at every step of a run | finished |
| [detail/lifecycle.md](detail/lifecycle.md) | start and shutdown order, work in flight, cleanup, the single instance, the spawn rules | finished; written last, and not read by the other two architects |
| [detail/observability.md](detail/observability.md) | log levels and format, what is never logged, following one act by its request id, local metrics | finished; written last, and not read by the other two architects |
| [detail/conventions.md](detail/conventions.md) | names, folders, file and function shape for the new crates | finished |
| [detail/validation-and-config.md](detail/validation-and-config.md) | the ten wire rules, the order of checks at each transport, the limits, settings | finished |
| [detail/testing.md](detail/testing.md) | the typed fake, the examples file, one test style per kind of operation | finished |
| [detail/rulebook.md](detail/rulebook.md) | the frame for every rule: its row format, its states, how old code comes under a rule, the order rules are switched on | built by a script from the closing tables of the detail files: 135 rules, of which 20 are enforced today, 15 are ratchets and 100 are planned. The rules of the seventeen files are listed under their own ids and not yet rewritten as rows; see the open list |
| [detail/page-joint.md](detail/page-joint.md) | how the page consumes the generated types, the reply, unknown values, signals and receipts | finished |
| [detail/joints.md](detail/joints.md) | the sixteen places where two parts meet, with the status of each: shown, partly shown or assumed | thin: one row a joint; see the open list |
| [detail/attack-fixes.md](detail/attack-fixes.md) | replacement text for the review's findings on events, processes, state and recovery, with the measurement behind one of them | finished; its texts are merged into the seventeen files, so it now reads as the record of why they changed |
| [detail/attack-answers.md](detail/attack-answers.md) | honest counts for "add one", the three parts that could go, the first three operations placed, what the compile sketch found | finished; merged, except the points the open list names |

Where a file under `detail/` and one of the seventeen disagree on a point the open list names, the
detail file is the newer decision and the other still has to be changed. Finding ids in this section
and in the two answer files are the review's own (B1 to B4, I1 to I16, m1 to m15); there, I1 to I16
are findings, not the invariants of section 2.

Numbers in the detail files carry a prefix per file (`pj-`, `er-`, `ps-`, `ct-`, `lc-`, `ob-` and
so on) and are defined in the file that uses them. That is an exception to "numbers live only in
[quality-and-budgets.md](quality-and-budgets.md)", and it is on the open list.

## 9. The open list

An outside review attacked this package on 2026-12-21: 4 blocking findings, 16 important, 15 minor,
and a table of 16 joints. This section says what was done about each and what was not. Nothing
open is recorded anywhere else.

### 9.1 What the review found, and where each finding stands

| Finding | In one line | State |
|---|---|---|
| B1 | a finished act could run twice after a crash | **fixed in the text**: [acts.md](acts.md) 4 and 8, Q12, [bot.md](bot.md) 2.3, [failure-modes.md](failure-modes.md) 2.1, T21; walked step by step in [detail/crash-table.md](detail/crash-table.md). The acceptance test of slice S19 is not yet reworded |
| B2 | a run's limits could be reset by removing ledger lines | **fixed in the text**: [bot.md](bot.md) 2.3 and 2.4, Q42, invariant I15 |
| B3 | the authority table contradicted itself on `report` and `ask` | **fixed in the text**: an eighth authority class, Run record, in [acts.md](acts.md) 5; T7 checks that no row is wider than its class. Record D5 does not yet name the class |
| B4 | a turn with no agent process had no transport | **fixed in the text**: [acts.md](acts.md) 6, invariant I3, [processes.md](processes.md) 2, [bot.md](bot.md) 2.4. Record D8 and [turn-engine.md](turn-engine.md) 2.2 do not yet mention the in-process call |
| I1 | the judge and the authority table both decide whether an agent's write needs the person | **decided, not written**: the door's admit step asks the judge; the table keeps the person's column, every `Never`, and a cell `Judge`; a card belongs to whoever asked |
| I7 | the door's settle step and the fact owner both answer "did it happen" | **decided, not written**: verify and settle ask the owner; the receipt carries the owner's revision |
| I2, I3, I4, I5, I6, I13 | a wait that never rings; an item over a stream's cap; the act log's flush; what outlives a build; empty app data with a keeper alive; one wrong citation | **fixed in the text**, from [detail/attack-fixes.md](detail/attack-fixes.md): [state-and-recovery.md](state-and-recovery.md) 5.6; Q27 and [events.md](events.md); [failure-modes.md](failure-modes.md) 2.1 with measurement M14; [ai-extension.md](ai-extension.md) 2.9; [processes.md](processes.md) 6.4 and 6.5; [acts.md](acts.md) 1 and slice S12. Left out: the I11 inventory test's wording for 6.6, and whether the disk's cache is forced on Windows and Linux (not measured) |
| one form for "cannot tell" | six encodings of "unknown" | **fixed in the text**: known, known as of a time, unknown with a reason, and one list of reasons, in [state-and-recovery.md](state-and-recovery.md) 4; a wake is no longer a gap ([events.md](events.md) 4). Not reread: every later sentence of state-and-recovery.md and failure-modes.md that says "gap" for a wake or "marked since before sleep" |
| one reply, one outcome | several reply shapes | **answered**: [detail/errors.md](detail/errors.md) 3, and [acts.md](acts.md) 4 now points there. The door-level codes listed in acts.md were not reread against the list in errors.md |
| I8 | which caller kinds may ask a query | **open**: a query is for the person only unless its file names other caller kinds, shown in the generated table; ids that must stay in Rust get a type that cannot be serialized |
| I9 | a provider is "one row" but also needs an outbound line | **open**: the count becomes 1 row, 2 golden files and 1 outbound line |
| I10 | slice order: reads before their owner exists; S06 and S05; where Q2 is first met; tests T8, T11 to T13 and T17 to T20 belong to no slice | **open** |
| I11 | slices S03, S05, S16, S17 and S20 do not say what happens on Linux and Windows | **open** |
| I12, I14 | "2 files and 1 line" holds only for the easiest case; ten budgets have no source and are not marked proposed | **fixed in the text**: [ai-extension.md](ai-extension.md) 5 says "at best" and when, with the recounted ideas; the ten budgets are marked *proposed* with their reason in [quality-and-budgets.md](quality-and-budgets.md). Not done: the "true when" and "otherwise" columns for every table of section 5; the example operation is still `listening_ports`, which the answer renames to `listening_ports` keyed by a process key |
| three parts that could go | the beat as its own actor; the generated catalogue pages; the keeper in the committed order | **fixed in the text**: there is no beat actor ([facts.md](facts.md) 2.2; a lane paces itself, the clock port notices a sleep); no Markdown catalogue page is generated; slices S20 and S21 are marked "not started until the trigger". The keeper for terminals comes from the approved core spec, so its timing is the owner's call. Not reread: the section 3 "Why" matrices of facts.md and processes.md, which still argue for the beat as chosen |
| I15 | triggers need a reader that no record allows | **open** |
| I16 | the two newer research files have had no citation check | **closed**: both passed `citation-checker` before they merged (#4873); claims it found partly supported were narrowed, and sources whose terms bar reuse were removed |
| m1, m14 | the glossary's act door lacked "settle"; "trait object" | **fixed in the text** |
| m2, m3, m5, m6, m7, m9, m12, m15 | small contradictions in events, processes, state and the bot's ceilings | **fixed in the text** |
| m4, m8, m10, m11, m13 | a second timer owner (now moot in part: standing work wakes itself); how long a claim lasts; the keeper memory figure; two numbers outside their home; class Own against the meaning of "act" | **open** |
| two points on over-engineering | merging ratchet R16 into R11 and dropping Q38; `model-providers` as rows or as one enum | **open**, not answered |

### 9.2 Words

The review found words with two meanings. Three were renamed everywhere in the seventeen files:
capability to **operation**, door in the sense of a way in to **transport** (the act door keeps its
name), and a bot's vault file from skill to **playbook**. Still open:

- **Snapshot** now means only what a stream starts from ([glossary.md](glossary.md)), but about
  fifteen sentences in facts.md, events.md, processes.md and state-and-recovery.md still use it for
  one whole reading of the process table.
- **Supervisor** means a run's state machine; concurrency.md still cites sources that use the word
  for what this package calls the restart guard.
- **Lease** means a watcher's renewable claim; an act that needs a fresh read should say "fresh
  read".
- Three wire spellings were aligned at the merge (`as-of`, `sinceAt`, `cardId`); one sentence of
  [detail/attack-answers.md](detail/attack-answers.md), section 6, still describes them as open.
- **Claim** is used twice in the detail files: the door's claim on a target, and a run's claim of
  a step in its counters. **Event** is used there for a log line, while this package avoids the
  word for anything on the wire. Neither is ruled.
- The detail words (reply, failure, failure class, detail, request id, outcome, example, limit)
  are in the glossary; the seventeen files were not reread against them.

### 9.3 What is shown and what is assumed

Of the sixteen joints, four are shown (two by code or a measurement in the repository, one by a
compile check only, one on paper only), four are partly shown and eight are assumed
([detail/joints.md](detail/joints.md)). The parts are each supported; that they work together is
mostly argued, not shown. What exists as evidence of fit:

- a compile-only sketch of the operation and act traits, kept beside this package and not part of
  it: it type-checks, and four wrong additions fail to compile as intended. It runs nothing.
- the joined crash table for a run ([detail/crash-table.md](detail/crash-table.md)), on paper.
- the page's joint, rule by rule ([detail/page-joint.md](detail/page-joint.md)), on paper.

One difference between today's code and this design was found late and is not reconciled:
today an agent program Atlas started for a conversation is ended with a terminate signal, one second, then a kill
(`src-tauri/src/acp/session/agent_process.rs:59`, `:114-127`); the core spec, Q22 and
[detail/lifecycle.md](detail/lifecycle.md) say two seconds and no automatic kill.

### 9.4 Not written

- **Worked examples.** Three features refactored on paper from today's code to the target (a Work
  status read, the answer to an agent's permission request, a tool server's vault write). Today's
  code was traced for all three; the walk-throughs were not written, so nothing of them was checked
  by the other two architects or against the rulebook.
- **Full rows for the joints**: deadline and bound, failure and unknown form, behaviour against an
  older build, and the six seam tests for each joint. Only the page's joint has them.
- **Fifteen failure messages** in [detail/rulebook.md](detail/rulebook.md) are marked "not yet
  worded"; the page joint's rows were not compared with the others for duplicates, and the rulebook's
  own section 5 lists eight rules still stated in two places.
- **The rulebook's second half.** The invariants, concurrency rules, tests and ratchets of the
  seventeen files are listed in [detail/rulebook.md](detail/rulebook.md) under their own ids, not
  as rule rows with a state; the rules of facts.md, events.md, processes.md, turn-engine.md and
  bot.md that are neither are not lifted at all.
- **Checks for the detail files.** The consistency check run on this package covered their links,
  language and frontmatter. It did not cover their rule ids, their numbers, or whether every
  finding has a reply.
- **A second review.** The fixes above were not attacked again.
