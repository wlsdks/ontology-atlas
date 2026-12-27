---
title: Atlas architecture
doc_type: architecture
status: current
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
system in its head. The second is that it stays **solid**: a rule is held by a type, a lint or a test, or by
review with the reason no check can hold it, and every way it can fail is written down.

**What runs today** (counted on 2026-12-27). The eight points below are the target, and are written as if it stood.
The crates and their borders stand, and so do the catalogue, the dispatcher and the act door; but of the 410
names the page can ask Rust for, 81 are operations of the catalogue and 329 are older commands beside it. The
process table and the load have an owner; 22 modules still read a source for themselves. Every conversation with
Claude Code or Codex is kept in Rust over the person's own program in a terminal; the page still turns it into a second
shape ([the refit plan](../specs/2026-12-27-refit-what-the-migration-left.md)), and the built-in agent has a loop of its own. There is no signal, no lease and no single resolver of status, and the keeper is not begun. What a
slice still owes is in [migration.md](migration.md) 2.1, and how each rule is held in
[detail/rulebook.md](detail/rulebook.md).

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
5. **One turn engine.** Every conversation with an agent is kept in Rust, over the person's own program,
   with one judge for permission requests. ([turn-engine.md](turn-engine.md))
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

Seventeen rules. Each is stated here once. Other files refer to it by number. "Held by" names the mechanism the
plan gives it. How much of that exists is the State of the invariant's row in
[detail/rulebook.md](detail/rulebook.md), section 7: `pnpm architecture:check -- --rule I8` prints it.

| # | Invariant | Held by |
|---|---|---|
| **I1** | **A fact has one owner.** One module reads a source; everyone else asks the owner | the source's read functions are refused by lint outside the owner's module; ratchet R4 |
| **I2** | **A change with no way back passes the door.** It destroys the only copy of something, or ends a program Atlas did not start, and no press in Atlas brings it back. Every other change of a repository holds a turn, and every change of a person's file states what it replaces ([acts.md](acts.md), section 4.1) | an act's code takes proofs only the door can make (I5, I6); one table gives every turn (`act-door/src/turns.rs`), and the door takes its claims there; a write in the person's folder is refused when the text it replaces is no longer there. Only a command takes a turn, inside `run_blocking`, and lends it (`source-rules/tests/structure_rules/turns.rs`). A Git command that changes a repository starts only with a `&Turn` (`hardened-git/src/purpose.rs`); that it is the turn of that repository is for the command to claim |
| **I3** | **The transport says who is calling.** A request never names its own caller or authority | `Caller` has no public constructor and no `Deserialize`; only a mint, one for each transport, can make one, and each transport module takes its own; a compile-fail test builds one without a mint; a schema test refuses an input with a caller field |
| **I4** | **Unknown is never written as ended, sent or done.** | the ending of an act can be `unknown`; property tests over random readings, some of which never come, hold that only a list that came ends an agent or takes a session away |
| **I5** | **A target is verified again just before the effect.** A process is named by its process key, never its id alone | `perform` takes `Cleared`, which only the door makes, after its second look, and which cannot be stored |
| **I6** | **Logged before done.** The line that says what will happen is on disk before it happens. Two exceptions, both for a log that cannot be written. Build output, which the next build makes again, is cleared on a full disk and its line follows (`REMOVES_REMADE`, built). Record D7: an act that only takes something away (a stop, or a revocation that narrows) may still run unrecorded; it is marked so on screen, and a note line is written when the log returns | the door makes `Cleared` only after the line is flushed. Planned, for the stops that become acts: only acts with `TAKES_AWAY_ONLY` are handed the unrecorded form, and only the four ports that take away accept it (narrowing cell, lease drop, ending a process, refusing a card); no file port does |
| **I7** | **Withdrawn with S08, which has the first signal: a signal carries no content.** | nothing today. Its plan: the `topics!` macro accepts only id types; a compile-fail test holds a text field |
| **I8** | **Permission rules live once, in Rust.** | one judge function; ratchet R6 to zero; the judge's table tests refuse a request outside the mandate |
| **I9** | **Withdrawn with S08, which has the leases: nothing is read without a lease.** One exception: the door's fresh read of one target, by that target's owner, within an act's deadline ([facts.md](facts.md), 2.3) | nothing today. Its plan: a lane reads only what the lease table says is wanted, and an architecture test holds that only a lane, or the owner's one fresh-read function, calls a source; a test with counting sources sees no read after the lease is gone (budget Q2) |
| **I10** | **Every wait has a deadline and every queue a bound.** | the service lint file refuses unbounded channels, thread spawns, blocking in place and waiting on a program without a deadline; ratchet R8 |
| **I11** | **Files are the truth.** App data holds only what can be rebuilt, records of what Atlas did, and consent | an inventory test lists every file the app process can write under app data, each marked rebuildable, record or consent; that a start with empty app data gives the same facts is held by review |
| **I12** | **The keeper holds handles, never rules.** | a dependency check on the keeper's closure; its message list is a committed file with no domain word in it |
| **I13** | **Domains meet through a fact, then a composition, then a port.** No service crate depends on another | `family_boundary.rs`, which already fails this edge by name |
| **I14** | **An agent gets no authority the person did not give.** | the authority table: authority class by caller kind, each cell one of a closed set, committed; the table of every act by caller kind is generated from it, and a new act fails the test until its generated row is committed |
| **I15** | **A run's limits are code.** Depth, attempts, ceilings and the breaker are checked by the supervisor and the door, never left to a prompt | a scripted planner that asks for one attempt too many is refused, with no model in the test; a ledger with its failed-attempt lines removed still refuses the fourth attempt, because the counters are kept beside the allowance and not in the ledger; a counters file put back from an older copy is refused, because its generation is not the one in the keychain |
| **I16** | **An edge is kept as a level, or its loss is declared.** What happened once (a report, a request, an exit) is held by its owner until consumed; a source that may have missed something says so with a gap | a question of a task's program stands in its `Talk` until answered, and a hook that was not heard is shown so (R-TURN-17). Planned, with the first owner that folds observations: a rule for what overflows (coalesce, gap or refuse); a property test drops each single observation from each script and checks the status stays equal or becomes unknown, never another definite value |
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
| see the rules at work on real code | [worked-examples.md](worked-examples.md), then [detail/rulebook.md](detail/rulebook.md) |
| change the page's side of a call | [detail/page-joint.md](detail/page-joint.md) |

## 4. Who decides what

No two files decide the same question.

| Question | Decided in |
|---|---|
| Words | glossary.md |
| Crates, layers, who may depend on whom | layers.md |
| Adding a small feature, and taking one out | small-features.md |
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
| The page's side of the joint to Rust | detail/page-joint.md |
| Where two parts meet, and what shows each joint works | detail/joints.md |
| Every rule's id, state, mechanism and message | detail/rulebook.md (an index: each rule is stated and argued once, in the file it names) |
| How three real paths run today and in the target | worked-examples.md (it decides nothing: it walks the rules) |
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
  Ideas only: no code, names or layout were taken, and every borrowed idea names the Atlas problem it
  solves in its Why block.
- An outside review attacked it the same day (section 9). On 2026-12-22 a lead architect closed every
  finding: a principal engineer built and ran a small sketch or measurement for each joint and each
  close design call, a failure architect wrote each joint's failure, unknown, older-build and
  platform rows, and cheaper helper agents swept words and citations. The results of the sketches
  are one experiment post, [the joint proofs](../experiments/2026-12-22-architecture-joint-proofs.md);
  the sketches themselves are not committed, and each joint names the slice test that replaces it.
- Fifteen measurements (M1 to M15) read the kernel, Git, file sizes and the cost of a flush; none
  changed the repository. Paths in [migration.md](migration.md) were checked to exist at `main` with
  the deps-and-idioms branch merged (`4584c9ce63`).
- Windows and Linux are answered per port ([layers.md](layers.md) 8), per slice
  ([migration.md](migration.md)) and per joint ([detail/joints.md](detail/joints.md)); where a
  system was not run, the row says so.
- This section is of 2026-12-22, before the first slice; what is built since is in
  [migration.md](migration.md), section 2.1. Not done: the Windows halves of J5, J10, J12 and J15
  rest on the platform's documentation.

## 8. The detail files

The files above say what the parts are and why. The files under [detail/](detail/) say
how code is written against them: the one error shape, the wire rules, the page's side, the stores,
start and shutdown, logs, tests. Their rules are stated in place and indexed once in the rulebook;
their numbers are in [quality-and-budgets.md](quality-and-budgets.md), section 8.

| File | Owns |
|---|---|
| [detail/errors.md](detail/errors.md) | the one reply, the one outcome, the failure shape, the seven failure classes, who computes a retry, where a panic is caught |
| [detail/persistence.md](detail/persistence.md) | every store Atlas writes: its kind, its format number, its write rule, its trim, what another build does with it |
| [detail/crash-table.md](detail/crash-table.md) | what the counters, the ledger and the act log each hold after a crash or a power cut at every step of a run |
| [detail/lifecycle.md](detail/lifecycle.md) | start and shutdown order, work in flight, cleanup, the single instance, the spawn and stop rules |
| [detail/observability.md](detail/observability.md) | log levels and format, what is never logged, following one act by its request id, local metrics |
| [detail/conventions.md](detail/conventions.md) | names, folders, file and function shape for the new crates |
| [detail/validation-and-config.md](detail/validation-and-config.md) | the ten wire rules, the order of checks at each transport, the limits, settings |
| [detail/testing.md](detail/testing.md) | the typed fake, the examples file, one test style per kind of operation |
| [detail/rulebook.md](detail/rulebook.md) | the one table of rule rows: id, sentence, owner, mechanism, message, state, binds; the order rules switch on |
| [detail/page-joint.md](detail/page-joint.md) | how the page consumes the generated types, the reply, unknown values, signals and receipts |
| [detail/joints.md](detail/joints.md) | the sixteen places where two parts meet: what shows each, its full row, and the design checks |
| [detail/attack-fixes.md](detail/attack-fixes.md), [detail/attack-answers.md](detail/attack-answers.md) | historical: the review's answers of 2026-12-21, each since written into the file it names, which wins |

Finding ids in section 9 and in the two historical files are the review's own (B1 to B4, I1 to
I16, m1 to m15); there, I1 to I16 are findings, not the invariants of section 2.

## 9. How the review's findings were closed

An outside review attacked this package on 2026-12-21: 4 blocking findings, 16 important, 15 minor,
a table of 16 joints, words with two meanings and two points of over-engineering. Finding ids are the review's own; "finding I8" is not invariant I8. Each is now
decided and written in the file that owns it. Nothing is open.

| Finding | In one line | Written in |
|---|---|---|
| B1 | a finished act could run twice after a crash | [acts.md](acts.md) 4 and 8; [detail/crash-table.md](detail/crash-table.md); S22's acceptance; shown by J8 |
| B2 | a run's limits could be reset by removing ledger lines | [bot.md](bot.md) 2.3 and 2.4, Q42, I15; shown by J8 |
| B3 | the authority table contradicted itself on `report` and `ask` | the class Run record in [acts.md](acts.md) 5 and record D5 |
| B4 | a turn with no agent process had no transport | the in-process turn transport: [acts.md](acts.md) 6, [turn-engine.md](turn-engine.md), record D8 |
| finding I1 | the judge and the authority table both decided one question | one decider: the cell `Judge`, admit split around the offer, `Never` before any read ([acts.md](acts.md) 5); shown by J7 |
| finding I7 | the door's settle and the fact owner both answered "did it happen" | the fresh read from the owner, `settled(&Fresh<…>)` with no receiver ([acts.md](acts.md) 4, [facts.md](facts.md)); shown by J2 and J3 |
| finding I2 to finding I6, finding I13 | a wait that never rings; a stream's cap; the flush; files across builds; app data with a keeper; a citation | [state-and-recovery.md](state-and-recovery.md), [events.md](events.md), [detail/persistence.md](detail/persistence.md) 2.1, [processes.md](processes.md) 6 |
| finding I8 | which caller kinds may ask a query | the read class `PersonOnly` or `Shared` ([acts.md](acts.md) 5) |
| finding I9 | a provider also needs an outbound line | [ai-extension.md](ai-extension.md) 5.8; Q24 |
| finding I10 | slice order and tests with no slice | [migration.md](migration.md) 2 and 3: the facts track's order, fetches before owners, every test in a slice |
| finding I11 | Linux and Windows | [layers.md](layers.md) 8, a row per slice in [migration.md](migration.md), a row per joint in [detail/joints.md](detail/joints.md); slices S26 and S27 fix today's Windows defects |
| finding I12, finding I14 | the "add one" counts and unsourced budgets | [ai-extension.md](ai-extension.md) 5.8; budgets marked proposed in [quality-and-budgets.md](quality-and-budgets.md) |
| finding I15 | triggers need a reader | a trigger is never a reason to read ([bot.md](bot.md)) |
| finding I16 | research files without a citation check | both passed before they merged (#4873) |
| one form for "cannot tell", one reply | six encodings; several reply shapes | [state-and-recovery.md](state-and-recovery.md) 4 (one list of reasons, `Unnamed` added); [detail/errors.md](detail/errors.md) 3 and 3.1 |
| m1 to m15 | small contradictions, a second timer owner, how long a claim lasts, the keeper's memory, numbers outside their home, class Own | fixed in their files; the claim's length in [acts.md](acts.md) 4; Q30; every number now in [quality-and-budgets.md](quality-and-budgets.md) |
| the sixteen joints | most were argued, not shown | each shown, shown on the systems that ran, or risk A18, with full rows ([detail/joints.md](detail/joints.md)) |
| words | snapshot, supervisor, lease, claim, event each had two meanings | one meaning each ([glossary.md](glossary.md)): full read and present, restart guard, fresh read, reservation, log line; swept through every file on 2026-12-22 |
| over-engineering | R16 beside R11 and Q38; providers as rows or one enum | R16 merged into R11 and Q38 withdrawn ([quality-and-budgets.md](quality-and-budgets.md) 4); one enum whose match returns the row ([ai-extension.md](ai-extension.md) 2.6); both measured (DC1, OE1) |
| today's stop timing | one second then a kill, against the design's two seconds and no kill | measured (DC2) and decided in [detail/lifecycle.md](detail/lifecycle.md) 7 and [processes.md](processes.md) 4 |
| worked examples, full joint rows, failure messages, the rulebook's second half | not written at the review | [worked-examples.md](worked-examples.md); [detail/joints.md](detail/joints.md); [detail/rulebook.md](detail/rulebook.md), which now holds every rule as a row, the package's own ids among them |

### 9.1 The second review

The closed package was reviewed again on 2026-12-22 by an independent code reviewer, with a check of
every cited line (477 citations: none missing, 130 shifted, which are re-pinned once the base lands),
and rechecked six times. No finding needed a redesign. Each is closed in the file named.

| Round | Finding | Closed in |
|---|---|---|
| review | 1. an unsettled act ran again once its receipt aged out | [acts.md](acts.md) 4 (an unsettled receipt is kept until closed; Check again is the receipt query; the tool server mints its ids); Q12 |
| review | 2. a supervisor restarted inside a living app read an act waiting on a card as spent | [acts.md](acts.md) 4 (`InFlight`, `Waiting`); [detail/crash-table.md](detail/crash-table.md) 3.1; J8's second model |
| review | 3. the judge's automatic Allow changed an agent's input outside the door | [acts.md](acts.md) 5, until the act that carried it went with S16 |
| review | 4. a hosted vault write had two roads | [acts.md](acts.md) 5: the tool server's tool, judged on the permission road |
| review | 5. I9 had an unstated exception | section 2, I9 |
| review | 6. a reboot was reported as "did not start" | [detail/crash-table.md](detail/crash-table.md) 3, row 4 |
| review | 7. an older counters file reset a run's limits | [detail/crash-table.md](detail/crash-table.md) 1, 2 and 4: the keychain generation; Q54 |
| review | 8. S28 could not pass while S25 added page parsers | [migration.md](migration.md) S25, S28 |
| review | 9. offer and press were not specified | [acts.md](acts.md) 4: the offer is a query, the press the admit |
| review | 10. slice order, needs and rows | [migration.md](migration.md) 2 and the slices named |
| review | 11. a rule stated twice, two names for one thing, numbers in two places | [detail/rulebook.md](detail/rulebook.md) links its owners and copies no sentence; [acts.md](acts.md) 7; `settled` |
| review | 12. proof gaps in J7, J8 and J12 | [detail/joints.md](detail/joints.md); [acts.md](acts.md) 6 |
| line check | `SANITIZED_ENV`; Tauri lines under the wrong version | [ai-extension.md](ai-extension.md) 5.8; [acts.md](acts.md) 2 |
| recheck 1 | R1. the automatic Allow met the agent's `Never` cell | [acts.md](acts.md) 5: the proof in place of the cell; Q55; Q13 |
| recheck 1 | R2. whose generation, with two writers | [detail/crash-table.md](detail/crash-table.md) 1: one writer and one generation per counters file |
| recheck 2 | R3. the proof bound the wrong id | [acts.md](acts.md) 5: it binds the conversation, the agent's request number, the option, the shown hash |
| recheck 2 | R4. a switch to Ask before every write was not obeyed mid-turn | [turn-engine.md](turn-engine.md) R-TURN-4: a mandate narrows, never widens, and has a revision |
| recheck 2 | R5. judged answers crowded the receipts; the log's trim had no rule | Q12; Q13 |
| recheck 3 | R6. a narrowing was lost across a keeper restart | [turn-engine.md](turn-engine.md) 2.3.1; [processes.md](processes.md) R-PROC-9 |
| recheck 3 | R7. a narrowing between verify and the line let one Allow through | [turn-engine.md](turn-engine.md) R-TURN-13 |
| recheck 4 | R8. a bot withdrawn mid-run went on | [bot.md](bot.md) R-BOT-5; [turn-engine.md](turn-engine.md) 2.3.2 |
| recheck 4 | R9. unlisting or dismissing did not reach a live turn | [turn-engine.md](turn-engine.md) 2.3.2, R-TURN-14 and R-TURN-15 |
| recheck 5 | R10. a busy conversation could be ended by a narrowing | [turn-engine.md](turn-engine.md) 2.3.2: the cell beside the inbox |
| recheck 5 | R11. a revocation could be refused on a full disk or answered `act-busy` | record D7, extended for the owner to confirm; a revocation claims no holder |
| recheck 5 | R12. an agent under its keeper during reattach was missed | [turn-engine.md](turn-engine.md) 2.3.2: every line is a holder; S21 |
| recheck 6 | R13. one flag let a revocation's deletions run unrecorded | [acts.md](acts.md) 7 and [turn-engine.md](turn-engine.md) 2.3.2: only the four take-away ports accept the unrecorded proof; deletions wait for the log |

The J8 model was extended to the review's three crash cases, in
[its own post](../experiments/2026-12-22-architecture-crash-table-second-model.md). Two items wait
outside the package: the owner's confirmation of the D7 extension, and the re-pin of shifted lines
once the base lands.
