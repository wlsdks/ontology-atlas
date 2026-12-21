---
title: Architecture styles, and which fit a desktop app that runs and supervises agents
doc_type: research
status: current
area: architecture
date: 2026-12-21
---

# Architecture styles, and which fit a desktop app that runs and supervises agents

**Question.** What are the main kinds of software system architecture, and which
fit a desktop app with a Rust backend, no server and files on disk as the truth,
that reads agents' session files, hosts agents, serves MCP tools, manages Git
worktrees and processes, and is growing a control tower and a supervising bot?
The goals, in order: extension by AI must be easy and fast, the code must be
maintainable, and it must be solid.

**Answer.** No single style fits; five combine. The outer shape is a modular
monolith whose modules follow runtime dependencies (S11, S23, S24). Inside each
module, ports and adapters put every agent, tool and disk behind a small
interface, so a new agent or tool is a new adapter (S1, S27). Long-lived things
(agent sessions, child processes, watchers) are supervised actors (S5, S6,
S19). Modules tell each other and the page what changed through thin event
notifications, while the files stay the truth (S2, S26, S28). Every write passes
one command path whose middleware logs, asks permission and keeps undo (S25).
Long workflows keep a step journal on disk (S16, S31, S36). Full event sourcing,
CQRS, CRDT sync and microservices do not fit now (S3, S7, S12, S30).

Sections 1 to 16 take each style in turn. Section 17 ranks them for Atlas and
shows how they combine. The fit verdicts are this document's judgement, made from
the sources and the context the question gives; no source judged Atlas.

## 1. Layered (n-tier)

- **Idea.** Split the program into presentation, domain logic and data access;
  each layer uses only the one below it (S10).
- **Solves.** Lets a developer think about one layer at a time, run one domain
  under several front ends, and test logic without a UI (S10).
- **Costs.** A change often runs through every layer; teams split by layer meet
  friction; layers grow large on their own (S10). When the domain depends on the
  data layer, logic stays tied to storage technology (S9).
- **Fits** small programs, or the inside of one module. **Not** as the top-level
  split of a large program, which should be split by domain with layers inside
  each part (S10).
- **Verdict.** Use only inside a module; never as the top-level folders.

## 2. Hexagonal (ports and adapters)

- **Idea.** The application core talks to the outside only through ports,
  interfaces named for a purpose; adapters translate one technology to one port,
  and several adapters can serve one port (S1).
- **Solves.** Logic leaking into UI or storage code, which makes it untestable and
  unable to run headless. Driving adapters (a UI, a test harness, a batch run)
  call in; driven adapters (a database, a notifier, a mock) are called out (S1).
- **Costs.** The paper names few costs of the pattern itself; the problems it
  lists are those of working without it. The line that matters is inside against
  outside, and the paper leans on tests to catch logic leaking across it (S1).
  Elsewhere, inversion of control added to fix boundary breaks made code harder
  to follow (S24).
- **Fits** a core that must talk to many interchangeable outside systems.
  **Not** a thin CRUD screen with one data source.
- **Verdict.** Strong fit: each agent runtime, MCP, Git, the file system and the
  process table become driven ports, so adding an agent is adding an adapter.

## 3. Clean and onion

- **Idea.** Concentric rings with the domain at the centre; source dependencies
  point inward only, and an inner ring owns the interfaces outer rings implement
  (S8, S9).
- **Solves.** UI and logic coupled to data access, which ages with the storage
  technology and forces rewrites (S9). It restates hexagonal and similar
  styles as one rule (S8).
- **Requires.** Many interfaces and runtime injection, an object-oriented
  leaning, and treating the database as an outside service; it is not meant for
  small sites (S9). Only plain data crosses a ring, which means translation code
  (S8).
- **Fits** long-lived applications with complex domain rules (S9). **Not**
  where the extra rings only add mapping code.
- **Verdict.** Take its one rule, dependencies point inward, and skip the full
  ring set; in Rust a trait at the port is enough.

## 4. Event-driven

- **Idea.** Components react to messages that say something happened. The name
  covers four different patterns: event notification, event-carried state
  transfer, event sourcing and CQRS (S2).
- **Solves.** Notification decouples sender from receivers and is simple.
  Event-carried state transfer lets receivers keep their own copy, so they work
  while the source is down and load on it falls (S2).
- **Costs.** With notification the overall flow is not visible in the code, only
  in a running system; a command dressed as an event is a common trap. State
  transfer copies data and leaves each receiver to keep its copy right (S2). An
  in-process broadcast channel drops the oldest events for a slow receiver and
  tells it how many it lost (S26).
- **Fits** many independent reactions to one change. **Not** a flow where the
  steps must happen in a known order; that needs a central coordinator (S16).
- **Verdict.** Fit, as thin notifications that a session or file changed, which
  receivers answer by rereading the truth. Between Rust and the page, Tauri
  events are one-way and fire-and-forget, while commands return a result (S28).

## 5. Event sourcing

- **Idea.** Store every change as an event in an ordered log and derive the
  current state by replaying it (S4).
- **Solves.** Full audit, rebuilding state from scratch, asking what the state
  was at any past time, and fixing history by reversing and replaying (S4).
- **Costs.** Replay repeats side effects unless outside calls are fenced off;
  answers from outside systems must be recorded; long logs need snapshots (S4).
  A study of 19 systems and 25 engineers named five challenges, not ranked:
  evolving event schemas, a steep learning curve, immature tools, rebuilding
  projections and data privacy (S30).
- **Fits** domains where history is the product, such as ledgers. **Not** where
  ordinary files are already the truth.
- **Verdict.** Do not adopt as the store: Markdown on disk is the truth and Git
  keeps its history. Borrow its rule that everything derived can be thrown away
  and rebuilt (S4).

## 6. CQRS

- **Idea.** Use one model to change data and another to read it (S3).
- **Solves.** A domain too complex for one model, or reads that far outnumber
  writes; each side is tuned on its own (S3).
- **Costs.** Two models to keep in step; the author reports that most CQRS
  projects he saw went badly, slowing teams and adding risk; most systems should
  stay with create-read-update-delete. Apply it, if at all, to one bounded part,
  where a separate reporting store may be enough (S3).
- **Verdict.** Not as an architecture. A rebuildable read index beside the files
  is already the light form S3 allows, and should stay that small.

## 7. Actor model and supervision trees

- **Idea.** Units of state that share nothing and talk only by messages; in
  Erlang/OTP, workers do the work and supervisors watch them and can restart
  them, arranged as a tree (S5).
- **Solves.** Fault tolerance: a crashed worker comes back in a known state
  instead of taking the program down. A supervisor can restart just the failed
  child, every child, or the failed one plus those started after it; per child,
  it restarts always, only after an abnormal exit, or never (S6).
- **Costs.** Too many restarts in a short window stop the supervisor and pass
  the failure up; nested supervisors multiply restart limits (S6). In Rust, two
  actors each waiting to send into the other's full queue can block forever, and
  a ring of actors keeping one another's senders alive means none of them ever
  ends (S19). With panics set to abort, a panic ends the program instead of
  reaching the supervisor (S29).
- **Fits** many long-lived, independently failing things. **Not** short pure
  computations.
- **Verdict.** Strong fit for agent sessions, child processes, file watchers and
  the supervising bot. In Rust an actor is a task that owns its state plus a
  handle holding a channel sender (S19); a maintained library offers OTP-style
  supervision if the hand-written form is not enough (S29).

## 8. Microkernel (plug-in)

- **Idea.** A small core plus extensions that plug in through a declared
  contract. VS Code runs extensions in an extension host isolated from the
  editor and loads each only on its declared activation events (S21). MCP has one
  host that creates a client per server; servers expose tools and resources and
  are local processes or remote services (S27).
- **Solves.** Growth without touching the core, and isolation: a misbehaving
  extension should not slow the editor (S21). An MCP server gets only the
  context it needs, the host keeps the conversation and controls any contact
  between servers, and features are added through capabilities agreed at
  start (S27).
- **Costs.** The contract becomes public and must stay compatible (S27).
- **Verdict.** Strong fit, already in place through MCP and agent protocols:
  extensions live in processes behind a protocol, which matches Atlas's rule
  that it never runs third-party plug-in code.

## 9. Pipes and filters

- **Idea.** Break one job into small independent steps (filters) joined by
  channels (pipes); every filter has the same simple input and output, so steps
  can be added, removed or reordered without changing the others (S35).
- **Solves.** Several processing steps for each incoming item that should stay
  independent and recombinable (S35).
- **Costs.** A step may receive the same item twice, so each must be safe to
  repeat, by dropping duplicates or by making a repeat harmless (S37). Bounded
  channels between steps give backpressure instead of unbounded queues (S19).
  That a pipeline suits batch flow rather than synchronous request and response
  is our reasoning.
- **Verdict.** Fit for ingestion: reading agent session files, normalising them
  and feeding the index.

## 10. Modular monolith

- **Idea.** One program and one deployment, split into modules with enforced
  boundaries; each module has a public interface and owns its data, organised
  by business concept instead of file type (S23).
- **Solves.** A codebase without boundaries, where small changes break unrelated
  tests and newcomers must learn everything, without the costs of distribution
  (S23). Systems that start this way can be split later; ones that start
  distributed often go wrong (S11).
- **Costs.** A boundary checker reported violations faster than teams fixed them;
  its public-interface checks were removed; grouping by name instead of runtime
  dependency failed; static checks missed dynamic loading, so runtime isolation
  tests were needed. A base package with no dependencies, held by CI, was the
  part that worked (S24).
- **Verdict.** Best outer shape: one Rust workspace of crates by
  responsibility, boundaries following real dependencies, a dependency-free base
  held by a check.

## 11. Microservices

- **Idea.** Many separately deployed services, each owning its data (S12).
- **Benefits.** Firm module boundaries, independent deployment and free choice
  of technology (S12).
- **Costs.** Slow and failing remote calls, eventual consistency, and heavy
  operations work; worth it only in complex systems (S12). Boundaries are hard to
  draw early and costly to move across services (S11).
- **Verdict.** Does not fit: a desktop app has one user, one machine and no
  operations team, and its boundaries can be had inside one program (S12, S23).

## 12. Local-first with CRDTs

- **Idea.** The main copy of the data lives on the user's device; CRDTs let each
  device edit alone and merge later without a server, and only edits to the same
  property at the same time conflict (S7).
- **Solves.** Speed, offline work, longevity and user control (S7).
- **Costs.** In 2019 the full change history grew large and slowed documents,
  could not easily be cut, and sync between peers was unreliable (S7). Automerge
  3 reports more than ten times less memory by keeping history compressed (S32).
- **Verdict.** The principles fit and are already Atlas's; CRDT sync does not
  fit now, because work is one person first and Git already merges Markdown.

## 13. Reactive and dataflow

- **Idea.** Derived values are functions of inputs; when an input changes, only
  what read it is recomputed. Salsa records what each function reads, memoises
  the result, and recomputes only what a change invalidates; rust-analyzer uses
  it (S20).
- **Solves.** Recomputing everything on each edit (S20).
- **Costs.** The computation must be deterministic in its inputs (S20).
- **Verdict.** Fit for the derived index and map views: a change to one file
  should recompute only what depends on it. Only one source was read here.

## 14. Command bus and mediator

- **Idea.** A command object states an intent and a bus routes it to its one
  handler; middleware on the bus adds logging, transactions or locking once for
  all handlers (S25). A mediator is the same routing inside one process, sending
  a request to one handler and a notification to many; that description is ours,
  not a cited source.
- **Solves.** Cross-cutting rules repeated in every handler (S25).
- **Costs.** Little value in very small programs without a service layer (S25).
  That the bus adds one more hop to trace is our inference.
- **Verdict.** Strong fit for writes: every change an agent or a person asks for
  becomes a typed command, and one middleware chain records it, checks
  permission and keeps undo. An MCP tool then maps to a command.

## 15. Saga and process manager

- **Idea.** A transaction that spans several parts becomes a sequence of local
  steps; when one fails a business rule, compensating steps undo the ones already
  done (S36). A process manager is the central part that keeps the state of a
  sequence and chooses the next step from intermediate results (S16).
- **Solves.** Multi-step work that cannot hold one atomic transaction (S36).
- **Costs.** There is no automatic rollback, so each compensation is designed by
  hand; concurrent sagas are not isolated from each other, which causes data
  anomalies that need countermeasures (S36). A central manager can become a
  bottleneck and is easy to overuse (S16). Coordination by events alone
  (choreography) hides the flow, as with any event notification (S2, S36); an
  orchestrator keeps it in one place (S16, S36).
- **Verdict.** Fit, orchestrated: creating a worktree, running an agent,
  checking, then merging or discarding is a saga whose compensation removes the
  worktree and branch.

## 16. Durable execution and workflow engines

- **Idea.** Workflow code runs to completion despite crashes: side effects run
  as retried activities, the engine records a history, and after a crash the
  code is replayed against it to resume (S17).
- **Solves.** Recovery code written by hand in every long workflow (S17).
- **Costs.** Workflow code must be deterministic: the same calls in the same
  order on replay; clocks, randomness and outside calls go through the engine;
  changing a running workflow needs versioning or patches (S18). Temporal needs a
  service that stores history in a database (S17). An embedded form keeps one
  row per step in SQLite with no server, but a crash between a step's effect and
  its log entry repeats the step, so effects need idempotency keys (S31).
  durare is a Rust library of this kind: no server or sidecar, steps
  checkpointed to SQLite for one machine or Postgres for several, compatible with
  the DBOS schema, side effects at least once; it is at version 0.5 and was first
  released in July 2026 (S34).
- **Verdict.** Take the mechanism, not a server: a step journal on disk per long
  workflow, written before and after each effect, with idempotent effects.
  durare is a candidate to evaluate against writing the journal ourselves.

## 17. Ranked for Atlas, and how they combine

1. **Modular monolith** as the outer shape (S11, S23, S24). Cost: boundaries
   decay without a check; keep the check small and test the runtime too (S24).
2. **Ports and adapters** inside each module (S1, S8). For goal 1, a new agent
   runtime or tool is one adapter against a known port, which an AI can write
   from one example. Cost: each port is indirection (S24); add one only where two
   adapters or a test double exist.
3. **Supervised actors** for live things (S5, S6, S19). For goal 3, a crashed
   session is restarted by policy instead of taking the app down. Cost: send
   loops between actors and actors keeping each other alive (S19).
4. **Command path with middleware** for every write (S25). Serves goals 1 and 3:
   a capability is a command plus a handler, and audit, permission and undo live
   once. Cost, by our inference: one hop more to trace.
5. **Event notification** to the page and between modules (S2, S26, S28).
   Cost: lost events for slow receivers (S26), so a receiver that lags rereads.
6. **Step journal with orchestration** for long workflows (S16, S31, S34, S36).
   Cost: determinism and idempotency discipline (S18, S31).
7. **Incremental dataflow** for derived views (S20) and **pipes and filters**
   for ingestion (S35), where those parts grow.

Combined, a request flows: page or agent → command (with middleware) → module
core → port → adapter (agent, Git, disk, process). Live adapters run as
supervised actors. A change emits a notification; the page and other modules
reread. A long workflow is an orchestrator that writes each step to its journal.
Out-of-process extensions arrive only through MCP and agent protocols (S27).

**Trade-offs.** Everything above costs indirection, which can slow a person
reading the code (S24); the counterweight is that each piece has one place and
one shape. Event notification hides flow (S2), so ordered work goes through the
orchestrator, not through chains of events (S16). The list deliberately leaves
out event sourcing as the store, CQRS, CRDT sync and microservices (S3, S7, S12,
S30).

## What stays unproven

- No source measured these styles in a desktop app like this one; the verdicts
  are judgement. Building one adapter, one supervised session and one journaled
  workflow as a spike, and timing how long an agent takes to add a second
  adapter, would test goal 1.
- Reactive dataflow rests on one source (S20). The original 1987 saga paper was
  not read; saga claims rest on S16 and S36, and neither names the point of no
  return after which steps can only be retried.
- durare (S34) is young; whether it fits our journal needs a trial.
- One page (S27) carried a block of instructions addressed to agents; it was
  data and was not followed.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Hexagonal architecture](https://alistair.cockburn.us/hexagonal-architecture/) | Alistair Cockburn, 2005-09-04 | 2026-12-21, part | all rights reserved; ideas only | Ports, adapters, driving and driven sides; inside against outside | ours | asserted |
| S2 | [What do you mean by Event-Driven?](https://martinfowler.com/articles/201701-event-driven.html) | Martin Fowler, 2017-02-07 | 2026-12-21, part | no licence seen; ideas only | Four event patterns, their benefits and costs | ours | asserted |
| S3 | [CQRS](https://martinfowler.com/bliki/CQRS.html) | Martin Fowler, 2011-07-14 | 2026-12-21, part | no licence seen; ideas only | When CQRS fits; most projects seen went badly | ours | asserted |
| S4 | [Event sourcing](https://martinfowler.com/eaaDev/EventSourcing.html) | Martin Fowler, 2005-12-12 | 2026-12-21, part | no licence seen; ideas only | Rebuild, temporal query, replay; side-effect and snapshot costs | ours | asserted |
| S5 | [OTP design principles](https://www.erlang.org/doc/system/design_principles.html) | Erlang/OTP team, undated | 2026-12-21, part | Apache-2.0 (erlang/otp repository) | Supervision tree, workers, behaviours; read twice, readings agree | ours | rule |
| S6 | [Supervisor behaviour](https://www.erlang.org/doc/system/sup_princ.html) | Erlang/OTP team, undated | 2026-12-21, part | Apache-2.0 (erlang/otp repository) | Restart strategies, intensity, child types, shutdown | ours | rule |
| S7 | [Local-first software](https://www.inkandswitch.com/essay/local-first/) | Martin Kleppmann and others, 2019-04 | 2026-12-21, part | no licence seen; ideas only | Seven ideals; CRDT strengths and 2019 weaknesses | ours | asserted |
| S8 | [The clean architecture](https://blog.cleancoder.com/uncle-bob/2012/08/13/the-clean-architecture.html) | Robert C. Martin, 2012-08-13 | 2026-12-21, part | no licence seen; ideas only | Dependency rule; plain data across rings | ours | asserted |
| S9 | [The onion architecture, part 1](https://jeffreypalermo.com/2008/07/the-onion-architecture-part-1/) | Jeffrey Palermo, 2008-07-29 | 2026-12-21, part | no licence seen; ideas only | Inward coupling; what it requires; not for small sites | ours | asserted |
| S10 | [Presentation domain data layering](https://martinfowler.com/bliki/PresentationDomainDataLayering.html) | Martin Fowler, 2015-08-26 | 2026-12-21, part | no licence seen; ideas only | Layering benefits and costs; split top level by domain | ours | asserted |
| S11 | [Monolith first](https://martinfowler.com/bliki/MonolithFirst.html) | Martin Fowler, 2015-06-03 | 2026-12-21, part | no licence seen; ideas only | Start whole, split later once boundaries settle | ours | asserted |
| S12 | [Microservice trade-offs](https://martinfowler.com/articles/microservice-trade-offs.html) | Martin Fowler, 2015-07-01 | 2026-12-21, part | no licence seen; ideas only | Benefits and costs of microservices | ours | asserted |
| S16 | [Process manager](https://www.enterpriseintegrationpatterns.com/patterns/messaging/ProcessManager.html) | Gregor Hohpe, Bobby Woolf, 2003 | 2026-12-21, part | pattern statements CC BY 4.0, rest copyright; ideas only | Central manager keeps sequence state; bottleneck risk | ours | asserted |
| S17 | [Understanding Temporal](https://docs.temporal.io/evaluate/understanding-temporal) | Temporal Technologies, 2026-12-02 | 2026-12-21, part | no licence seen; ideas only | Activities, history, replay; needs a service | ours | rule |
| S18 | [Workflow definition](https://docs.temporal.io/workflow-definition) | Temporal Technologies, 2026-11-24 | 2026-12-21, part | no licence seen; ideas only | Determinism and versioning of running workflows | ours | rule |
| S19 | [Actors with Tokio](https://ryhl.io/blog/actors-with-tokio/) | Alice Ryhl, 2021-02-13 | 2026-12-21, part | no licence seen; ideas only | Task plus handle; bounded channels; send loops and shutdown | ours | asserted |
| S20 | [Salsa overview](https://salsa-rs.github.io/salsa/overview.html) | Salsa project, undated | 2026-12-21, part | Apache-2.0 (salsa-rs/salsa repository) | Tracked functions, memoising, recompute only what changed | ours | rule |
| S21 | [Extension host](https://code.visualstudio.com/api/advanced-topics/extension-host) | VS Code team, 2026-12-15 | 2026-12-21, part | no docs licence seen; ideas only | Extensions in an isolated host; lazy activation | ours | rule |
| S23 | [Deconstructing the monolith](https://shopify.engineering/deconstructing-monolith-designing-software-maximizes-developer-productivity) | Kirsten Westeinde, 2019-02-21 | 2026-12-21, part | no licence seen; ideas only | Modular monolith: public interface, owned data, by domain | ours | asserted |
| S24 | [A Packwerk retrospective](https://shopify.engineering/a-packwerk-retrospective) | Gannon McGibbon, Chris Salzberg, 2024-02-07 | 2026-12-21, part | no licence seen; ideas only | What boundary enforcement did and did not achieve | ours | asserted |
| S25 | [Tactician](https://tactician.thephpleague.com/) | The League of Extraordinary Packages, undated | 2026-12-21, part | project MIT; ideas only | Command, handler, middleware on the bus | ours | rule |
| S26 | [tokio::sync::broadcast](https://docs.rs/tokio/latest/tokio/sync/broadcast/index.html) | Tokio project, undated | 2026-12-21, part | MIT (tokio-rs/tokio repository) | Slow receivers lose the oldest events and are told how many | ours | rule |
| S27 | [MCP architecture](https://modelcontextprotocol.io/specification/2025-11-25/architecture) | MCP specification, 2025-11-25 | 2026-12-21, full | not stated on the page; the repository LICENSE file gives the specification Apache-2.0 | Host, client, server roles; isolation; capability negotiation | ours | rule |
| S28 | [Tauri inter-process communication](https://v2.tauri.app/concept/inter-process-communication/) | Tauri Contributors, 2026-08-20 | 2026-12-21, part | CC BY / MIT (page footer) | Events one-way; commands return JSON results | ours | rule |
| S29 | [ractor](https://github.com/slawlor/ractor) | Sean Lawlor and contributors, undated | 2026-12-21, part | MIT | OTP-style supervision in Rust; panic=abort skips it | ours | rule |
| S30 | [Event sourced systems and their schema evolution](https://arxiv.org/abs/2104.01146) | Michiel Overeem and others, 2021-04-02 | 2026-12-21, part | CC BY-NC-ND 4.0; ideas only | 19 systems, 25 engineers; five challenges, unranked | ours | measured |
| S31 | [Building a durable execution engine with SQLite](https://www.morling.dev/blog/building-durable-execution-engine-with-sqlite/) | Gunnar Morling, 2025-11-20 | 2026-12-21, part | CC BY-SA 4.0 | Step log in embedded SQLite; repeat on crash; idempotency keys | ours | asserted |
| S32 | [Automerge 3](https://automerge.org/blog/automerge-3/) | Automerge contributors, 2025-07 | 2026-12-21, part | no licence seen; ideas only | History kept compressed; over ten times less memory | ours | measured |
| S34 | [durare](https://docs.rs/crate/durare/latest) | durare maintainers, 2026-10-07 | 2026-12-21, part | MIT or Apache-2.0 | In-process durable execution, DBOS-compatible; SQLite for one machine; no server | ours | rule |
| S35 | [Pipes and filters](https://www.enterpriseintegrationpatterns.com/patterns/messaging/PipesAndFilters.html) | Gregor Hohpe, Bobby Woolf, 2003 | 2026-12-21, part | pattern statements CC BY 4.0, rest copyright; ideas only | Independent steps with one interface, recombinable | ours | asserted |
| S36 | [Pattern: Saga](https://microservices.io/patterns/data/saga.html) | Chris Richardson, undated | 2026-12-21, part | all rights reserved; ideas only | Local steps, compensation, choreography and orchestration, no isolation | ours | asserted |
| S37 | [Idempotent receiver](https://www.enterpriseintegrationpatterns.com/patterns/messaging/IdempotentReceiver.html) | Bobby Woolf, 2003 | 2026-12-21, part | pattern statements CC BY 4.0, rest copyright; ideas only | Duplicates arrive; make repeats harmless | ours | asserted |
