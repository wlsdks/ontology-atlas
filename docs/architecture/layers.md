---
title: Layers, crates and who may depend on whom
doc_type: architecture
status: draft
area: architecture
date: 2026-12-21
---

# Layers, crates and who may depend on whom

**In one minute.** Atlas's Rust code has four kinds of crate, and each kind has one job:
**foundation touches** the outside and holds the shared words, **rule decides** with pure functions,
**service keeps** a part of the present while the app runs, and **program wires** the others into a
binary. A crate depends only on its own kind or an earlier one, and two service crates never depend
on each other. That rule exists today and a test holds it; what is missing is the service kind
itself, which has no crate yet (N2), and any rule at all inside the app crate, where 51 modules
reach each other over 223 edges with 11 mutual pairs (N18).

This file names the new crates, gives every domain crate one folder shape, and gives the app crate
four named places and a count that only falls. With it, the question "where does this go?" has one
answer that a test can check, which is what lets an agent add code without knowing the rest.

It does not decide what the crates do: [facts.md](facts.md), [acts.md](acts.md),
[turn-engine.md](turn-engine.md), [bot.md](bot.md) and [processes.md](processes.md) do. Words are
those of [glossary.md](glossary.md); numbers are in [quality-and-budgets.md](quality-and-budgets.md).

---

## 1. What stays

Record `4ad7e639` and its test stay as they are.

- Every workspace crate states a kind and a domain in its manifest, and the register in
  `docs/ARCHITECTURE.md` is generated from them (VERIFIED
  `src-tauri/crates/confined-files/tests/family_boundary.rs:977-1003`; `docs/ARCHITECTURE.md:301-382`).
- The edge rules are four, and each failure names the fix (VERIFIED `family_boundary.rs:1031-1051`):
  a crate depends only on its own kind or an earlier one, in the order foundation, rule, service,
  program; a service crate never depends on a service crate; a rule crate depends on a rule crate
  only along a listed edge, and the list only shrinks (26 today); a program never depends on a program.
- Rule and service crates carry one lint file that forbids naming a file or a process entry point,
  and the test proves each line of it can fail (VERIFIED `family_boundary.rs:578-720`).
- The fifteen domains stay (VERIFIED `family_boundary.rs:909-925`).

**Why this outer shape.** One program split into parts with enforced boundaries, each owning its
data, is the shape that can be split further later, where systems that start distributed often go
wrong (SOURCE styles S11, S23). The same team's later account of its boundary checker is the
warning this file is built on: violations were reported faster than they were fixed, grouping by
name instead of by real dependency failed, and what held was a base with no dependencies, kept by CI
(SOURCE styles S24). So every rule here is a test that fails, never a report, and every list only
shrinks. An editor's maintainers report the same drift without a guard: a layer meant to be neutral
became bound to its front end (SOURCE systems S20).

## 2. The four kinds, in one picture

```
   program      the app            tool server        agent-keeper        site-data
   (wires)      shell, transports,   (outside agents,   (holds one hosted
                compositions,      turn tools)        agent's handles)
                root, legacy
                   │
                   │ depends on, and wires at start
                   ▼
   service      machine-facts   repository-state   agent-facts   turn-engine   standing-work
   (keeps)         ·  ·  ·  ·  ·  ·  no edge between any two of these  ·  ·  ·  ·  ·
                   │
                   ▼
   rule         agent-status   turn-judge   run-plan   agent-programs   model-providers
   (decides)    and the 28 rule crates of today
                   │
                   ▼
   foundation   atlas-contract   act-door         actor-kit          machine-calls
   (touches,    (the words)      (dispatcher,     (actors, inboxes,  (lists and signals
   and the                       door, act log)   lanes, hub)        processes)
   words)       confined-files   hardened-git   vault-index   agent-undo   vault-document   answer-format
```

One request, top to bottom:

```
 caller ─► a transport (program) ─► dispatch (foundation) ─► the operation's code (service, or a composition)
                                                          │ decides with ─► a rule crate
                                                          │ reaches out through ─► a port
                                                          ▼
                                             the port's implementation (foundation), wired by the root
```

## 3. The new crates

"Domain" is the value in the manifest. [migration.md](migration.md) says which slice first builds each.

| Crate | Kind | Domain | Holds | Never holds |
|---|---|---|---|---|
| `atlas-contract` | foundation | shared | the words every crate shares: `Operation`, `Query`, `Fetch`, `Act`, `Stream`; `Answers`, `Fetches`; `Caller`'s kinds; the authority classes; ids and `ProcessKey`; the `topics!` list; `FailureCode` | a file, a thread, a store, `tauri`, an async runtime |
| `act-door` | foundation | shared | the catalogue builder and `dispatch`; the door's steps; the proofs `Verified` and `Logged` and the only code that makes them; `Performs`; the effect ports' traits; the act log's writer; receipts; the authority table | any knowledge of a domain: no process rule, no Git rule |
| `actor-kit` | foundation | shared | what every long-lived part is built from: the one function that starts an actor and the restart guard; the inbox constructor with its overflow rule; the clock port; `run_blocking` with its classes; the lease table and the lane; the signal hub ([concurrency.md](concurrency.md), [events.md](events.md)) | any knowledge of a domain or a source |
| `machine-calls` | foundation | machine | the only code that lists processes, registers an exit notice or signals a process; it implements the process ports | which process should be signalled, or when |
| `agent-status` | rule | machine | the resolver: observations in, status out | a clock, a file |
| `turn-judge` | rule | conversations | the judge: a request and a mandate in, an answer out | the page's wording |
| `run-plan` | rule | standing-work | a plan's shape and the supervisor's transitions as pure functions | a timer, an agent |
| `agent-programs` | rule | agent-setup | one adapter per agent program ([ai-extension.md](ai-extension.md), section 2.5) | a process start: it describes one, it never runs one |
| `model-providers` | rule | conversations | the provider rows and one module per dialect ([ai-extension.md](ai-extension.md), section 2.6) | a network call, a key |
| `machine-facts` | service | machine | the owner of load, long programs and ports ([facts.md](facts.md)) | a Git read |
| `repository-state` | service | repository | the owner of worktrees and their state | a process listing |
| `agent-facts` | service | machine | the owner of agents: it joins observations through `agent-status` | a status rule of its own |
| `turn-engine` | service | conversations | every conversation and its turns; the two runners | a permission rule: it asks `turn-judge` |
| `standing-work` | service | standing-work | the supervisor, runs, the report queue | a model's judgment in a limit (I15) |
| `agent-keeper` | program | hosted-sessions | one hosted agent's handles (I12) | any rule |

Three notes.

- **`model-providers` is in Conversations** because its first user is the API runner. If connecting
  a key in Settings becomes its larger user, its domain becomes `consent-and-settings`; the crate
  does not change.
- **The terminal track's crates** (`session-terminals`, `session-progress`, `hosted-sessions`,
  core spec 7) are not renamed or moved by this file. Whether `agent-keeper` and the terminal keeper
  are one program is [processes.md](processes.md)'s decision.
- **The tool server links none of the service crates.** It learns the turn tools over the turn
  socket ([acts.md](acts.md), section 6). It may depend on `atlas-contract` for the shape of that
  message and on nothing else that is new.

## 4. Decisions

### 4.1 The dispatcher and the door are one foundation crate, apart from the words

**Problem.** The proofs that make an act safe are only as strong as the boundary around the code
that makes them, and in Rust that boundary is the crate.

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep today's**: each act in its feature's folder in the app crate | −− | 0 | ++ | − | − |
| **B. The door as a service crate** | + | 0 | + | + | −− |
| **C. The door inside the app crate** | 0 | 0 | + | 0 | − |
| **D. One crate for the words and the door** | + | − | + | 0 | − |
| **E. Two foundation crates: `atlas-contract` for the words, `act-door` for the dispatcher, the door and the proofs** (chosen) | ++ | 0 | + | ++ | + |

**Evidence.**

- Against B. A domain's act must name `Verified`, `Logged` and `Performs` to be written at all. If
  those lived in a service crate, every domain crate with an act would depend on a service crate,
  which the edge rule refuses in words that already exist: "services meet through a fact, a
  composition or a port, never a dependency" (VERIFIED `family_boundary.rs:1034-1036`).
- Against C. Inside one crate every module can reach a `pub(crate)` constructor. With 51 modules and
  3.5 MB in that crate (N18, N22), "only the door makes a proof" would be a convention there,
  not a fact. In its own crate the constructor is private and the compiler holds it.
- Against D. The words are needed by every rule crate, which must stay pure. The door owns a file and
  a writer. One crate for both gives every rule crate a file-owning dependency and rebuilds
  everything when the door's inside changes.
- For E. A foundation crate may own one store: `agent-undo` and `vault-index` do today (core spec
  3.1). `act-door` owns the act log and knows no domain, which is that kind's definition.

**What follows for the two crates.** `Act` itself (a name and types) is a word and lives in
`atlas-contract`. `Performs`, the effect ports' traits and the proofs live in `act-door`, because
their signatures name the proofs. `machine-calls` depends on `act-door` so that its signal function
can take `Verified<ProcessKey>` and `Logged`; an edge between two foundation crates is allowed.

**Would make us switch.** A second program needs the dispatcher without the act log. Then the
dispatcher becomes its own foundation crate and the door depends on it.

### 4.2 Service crates never depend on each other; acts live in their domain

The sentence to hold: *service crates never depend on each other, so an act's code lives in its
domain's crate and the door calls it as a function already bound to its ports, one closure per operation, wired at the composition root.* Three
precisions make it hold.

**Problem.** An act often needs to know something another domain owns, and the easy way to get it is
a dependency that turns two domains into one.

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep today's**: modules call each other freely inside the app crate | − | 0 | ++ | − | − |
| **B. Services may depend on services along a listed order** | 0 | 0 | + | 0 | 0 |
| **C. All acts in one crate that depends on every domain** | 0 | 0 | 0 | − | −− |
| **D. No service-to-service edge. An act is written in its domain's crate, registered with the door by the root, and reaches another domain only through a port a composition fills** (chosen) | ++ | 0 | + | ++ | + |

**Evidence.**

- Against A. Eleven pairs of modules already depend on each other in both directions, `git`↔`vault`
  and `git`↔`llm` among them (N18). Nothing reports a twelfth.
- Against B. An order between domains is a judgment that changes, and each listed edge lets a test of
  one domain need the other's world. The rule crates have such a list, and the record's own rule for
  it is that it only shrinks (VERIFIED `family_boundary.rs:927-929`). Service crates start at zero
  edges (N2); the cheapest moment to keep zero is before the first one.
- Against C. A crate that depends on every domain is rebuilt by every change and is edited by every
  act's author: it is the 290-name handler list again (N1), with 189 changes in 30 days to one file.
- For D. The core spec decided the three ways domains meet (fact, composition, port; core spec 3.4),
  and they are enough for acts too, as the precisions below show.

**The three precisions.**

1. **What "wired at the composition root" means.** Each domain crate exposes one function,
   `register(&mut CatalogueBuilder, &Domain)`. The root calls each once. The builder stores, per
   operation, a function already bound to that domain's object; `dispatch` looks a name up and calls
   it. No crate below the app names two domains.
2. **How an act reads another domain's fact.** Through a port: a trait in the acting crate's
   `ports.rs` that says exactly what it needs ("which worktree holds this folder?"). A composition in
   the app crate implements it from the other owner's present. The act's own tests fill the port with
   a value. `ReadContext` therefore carries what the door knows (the caller's kind, the clock, the
   deadline) and nothing of any domain.
3. **Where an operation that joins two domains is declared.** In a composition, in the app crate,
   with its own `operations.rs`. The Running board (agents, worktrees and load in one fact sheet)
   is the first. A composition file does not name `tauri` (core spec 3.4, kept), so it is tested
   with no window.

**Would make us switch.** The falsifier of record `4ad7e639`, unchanged: a case where two service
crates must depend on each other and neither a fact, a composition nor a port can carry it.

### 4.3 Every domain crate has one folder shape

**Problem.** An agent that opens a crate it has never seen must know where a new file goes without
reading the crate.

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep today's**: each folder grew its own layout | 0 | 0 | ++ | − | − |
| **B. Layout by technical layer across the app** (`commands/`, `models/`, `services/`) | 0 | 0 | − | 0 | − |
| **C. One shape per service crate, by role, held by a test** (chosen) | + | 0 | + | + | ++ |

```
crates/<domain-crate>/
  Cargo.toml            [package.metadata.atlas] kind = "service", domain = "…"
  src/
    lib.rs              what the root needs: the domain's handle and `register`. Nothing else is public
    operations.rs     the list: one line per operation
    operations/       one file per operation, with its tests beside it
    present.rs          the present: the plain data the owner publishes
    owner.rs            the actor: its inbox, its lanes, when a revision rises
    ports.rs            traits for everything this crate needs from outside
  tests/
    catalogue.rs        the generator test: rewrites or compares this domain's generated files
```

**Evidence.**

- Against B. The core spec planned `src-tauri/src/commands/<domain>.rs` (core spec 3.5). A folder of
  every domain's commands is one more shared place to edit; the per-domain list replaces it.
- A service crate has no folder that touches the outside, because the lint file already forbids it
  the whole crate (core spec 9.1; VERIFIED `family_boundary.rs:578-720`). It asks through `ports.rs`,
  and a foundation crate answers. So the test fixture replaces the world by filling ports, with no
  stub of a file system or a process table.
- One operation per file means two agents adding two operations to one domain collide on one
  line of one list, not inside a file. The repository made 7,694 commits in 30 days (M12), so
  collisions are a daily cost, not a rare one.

**Held by.** Tests T1 and T3 of [ai-extension.md](ai-extension.md) (every operation file is listed;
one operation per file), and one row added to `family_boundary.rs`: a service crate with a public
item outside `lib.rs`'s named exports fails with "make it private, or export it from lib.rs with the
reason".

**Would make us switch.** A domain whose owner cannot be one actor. Then `owner.rs` becomes a folder;
the rest stays.

### 4.4 The app crate has four named places, and everything else is on a list that only shrinks

**Problem.** The app crate is where rules stop today: any of its 51 modules may use any other.

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep today's**: no rule inside the crate | − | 0 | ++ | −− | − |
| **B. Split the whole app crate into crates first, then build** | + | 0 | −− | + | −− |
| **C. Four named places for new code; today's modules on a legacy list; their edges a ratchet; a family leaves when its slice needs it** (chosen) | + | 0 | + | + | + |

```
src-tauri/src/
  lib.rs            the root: builds the owners, calls each `register`, fills the ports, installs the transports
  shell/            the window, the tray, menus, the updater, and every shell command
  transports/       one file per transport: page (the invoke handler), turn socket, notice socket, deep link …
  compositions/     modules that join two domains; they do not name `tauri`
  <legacy>/         today's modules, each on the legacy list until its family moves to a crate
```

| From ↓ may use → | shell | transports | compositions | domain crates | `act-door` | legacy |
|---|---|---|---|---|---|---|
| **root** (`lib.rs`) | yes | yes | yes | yes | yes | yes |
| **shell** | — | no | no | no | no | only its own shell commands' helpers |
| **transports** | no | — | no | no | yes: they call `dispatch` and nothing else | no |
| **compositions** | no | no | — | yes | yes | no |
| **legacy** | no | no | no | yes | yes | along today's edges only (R11) |

**Evidence.**

- Against B. The working rule of the core spec is that a part is built by its first user (core spec
  2). Moving 3.5 MB before any feature needs it is months with nothing a person can see, and the
  move itself is what would collide with 2,276 merges a month (M12).
- For C. The same shape already works one level up: the page's layers are held by
  `layer-import-directions` and a same-layer ratchet (`tests/contract/architecture/`), and the
  crates by `family_boundary.rs`. The app crate is the one level with no such test.
- A transport that may call only `dispatch` is what makes invariant I2 checkable inside the app crate: no
  transport can reach a domain around the dispatcher.

**The legacy list.** One committed file lists today's 51 modules and their 223 edges. The test fails
on a new edge or a new mutual pair, and on a listed edge that no longer exists until its line is
removed, as the rule-edge list does today (VERIFIED `family_boundary.rs:927-929`). A new top-level
module that is none of the four places fails with "a new domain starts as a crate: see
`pnpm operation:new`". This is ratchet R11.

**Would make us switch.** The ratchet blocking a fix that needs one new legacy edge more than once a
month. Then that family's move is pulled forward; the ratchet is not loosened.

### 4.5 Where the three largest parts live

| Part | Lives in | Why there |
|---|---|---|
| **The turn engine** | the service crate `turn-engine`; its two runners are modules of it; `turn-judge` is its rule crate; the page transport and the turn socket are doors in the app crate | it keeps state over time (a conversation), which is the service kind. It starts no program itself: it asks through a port (`AgentLink`; the core spec's `AgentLauncher`, widened to carry lines), which the holder in the app process fills first and a keeper fills later, so that move changes one wiring line |
| **The fact owners** | three service crates ([facts.md](facts.md)); the lanes are built by the root from `actor-kit`, because the root is the one thing that knows all three | each lane's read is a port; `machine-calls` and `hardened-git` implement them |
| **The act door** | the foundation crate `act-door` (4.1) | it must be nameable by every domain crate and private to all of them |

`standing-work` asks for a turn through a port (`TurnRunner`, core spec 3.4) that a composition
fills from `turn-engine`. Neither crate names the other.

## 5. "Where does this go?"

One table for a person or an agent, with the test that says so if it is put elsewhere.

| I am adding | It goes in | Held by |
|---|---|---|
| a fact, an act | `operations/` of its domain's crate | T1, T3 |
| a fact that joins two domains | a composition | the service edge rule |
| a pure decision (a status rule, a permission rule, a plan step) | a rule crate | the lint file: it cannot read a file or the time |
| a new way to touch the outside | a foundation crate, with its written exception | the lint file, and the exception tests |
| an agent program, a model provider | its file in `agent-programs`, its row in `model-providers` | T11 to T13 |
| something that needs the window or the tray | `shell/` | R1: the fall-through list names it |
| a new way for a caller to reach Atlas | `transports/`, and a row in [acts.md](acts.md)'s table of transports | I3 |
| a new domain | a new service crate from the scaffold | the legacy list refuses a new module |

## 6. Size and shape rules

- **One operation, one file.** A file under `operations/` holds one (T3).
- **Files over 800 lines** are ratchet R9 (N13). `architecture.md` forbids splitting a file for its length
  alone, so the ratchet is a count with named exceptions, each with its reason; it falls when a
  family moves, and a new file over the line must be added to the list by name.
- **A generated file is per domain**, never one for the app ([ai-extension.md](ai-extension.md),
  section 3).
- **A crate is added by its first user.** No crate in section 3 is created empty.

## 7. What stays open

| Open | Settled by |
|---|---|
| Whether building and testing an operation in a small crate is faster than in the app crate, and by how much | S04 measures both once; it has not been measured |
| Whether a composition becomes a crate | core spec 3.4, unchanged: the day a second program needs one |
| Whether `actor-kit` should be two crates (actors; lanes and the lease table) | the day a program needs one without the other |
