---
title: Layers, crates and who may depend on whom
doc_type: architecture
status: current
area: architecture
date: 2026-12-21
---

# Layers, crates and who may depend on whom

**In one minute.** Atlas's Rust code has four kinds of crate, and each kind has one job:
**foundation touches** the outside and holds the shared words, **rule decides** with pure functions,
**service keeps** a part of the present while the app runs, and **program wires** the others into a
binary. A fifth, **area**, stands between service and program: app code cut out of the app crate whole (4.4). A crate depends only on its own kind or an earlier one, and two service crates never depend
on each other. A test holds that rule. When this file was written, on 2026-12-21, no service crate
existed and nothing held the inside of the app crate, whose 51 modules reached each other in cycles.
Now `machine-facts`, `tower-watch` and `turn-engine` are service crates, and the app crate holds its named places alone
(T20), none of which names another (R11). The crates that exist are the register in
[ARCHITECTURE.md](../ARCHITECTURE.md); this file also names crates that do not, and says so.

This file gives every domain crate one folder shape, and gives the app crate
five named places and no other module. With it, the question "where does this go?" has one
answer that a test can check, which is what lets an agent add code without knowing the rest.

It does not decide what the crates do: [facts.md](facts.md), [acts.md](acts.md),
[turn-engine.md](turn-engine.md), [bot.md](bot.md) and [processes.md](processes.md) do. Words are
those of [glossary.md](glossary.md); numbers are in [quality-and-budgets.md](quality-and-budgets.md).

---

## 1. What stays

Record `4ad7e639` and its test stay as they are.

- Every workspace crate states a kind and a domain in its manifest, and the register
  `docs/.generated/crates-and-routes.md` is generated from them (VERIFIED
  `src-tauri/crates/source-rules/tests/family_boundary.rs`, `crate_rows`).
- The edge rules are four, and each failure names the fix (VERIFIED `family_boundary.rs:1042-1062`):
  a crate depends only on its own kind or an earlier one, in the order foundation, rule, service,
  area, program; a service crate never depends on a service crate; a rule crate depends on a rule crate
  only along an edge its manifest states under `stands_on`, where a new one is a line with its reason in the pull request; a program never depends on a program.
- Rule and service crates carry one lint file that forbids naming a file or a process entry point,
  and the test proves each line of it can fail (VERIFIED `family_boundary.rs:578-731`).
- The fifteen domains stay (VERIFIED `family_boundary.rs:920-936`).

**Why this outer shape.** One program split into parts with enforced boundaries, each owning its
data, is the shape that can be split further later, where systems that start distributed often go
wrong (SOURCE styles S11, S23). Atlas is one app on one computer: separate services would add wires
between parts that have no second machine to run on, while its real fault was the tangle inside one
crate (N18). The same team's later account of its boundary checker is the
warning this file is built on: violations were reported faster than they were fixed, grouping by
name instead of by real dependency failed, and what held was a base with no dependencies, kept by CI
(SOURCE styles S24). So every rule here is a test that fails, never a report. An editor's maintainers report the same drift without a guard: a layer meant to be neutral
became bound to its front end (SOURCE systems S20).

## 2. The four kinds, in one picture

```
   program      the app            tool server        agent-keeper        site-data
   (wires)      shell, transports,   (outside agents,   (holds one hosted
                compositions,      turn tools)        agent's handles)
                root
                   │
                   │ depends on, and wires at start
                   ▼
   service      machine-facts   repository-state   agent-facts   turn-engine   standing-work
   (keeps)         ·  ·  ·  ·  ·  ·  no edge between any two of these  ·  ·  ·  ·  ·
                   │
                   ▼
   rule         agent-status   turn-judge   run-plan   agent-programs   model-providers
   (decides)    and the rule crates of the register
                   │
                   ▼
   foundation   atlas-contract   act-door         actor-kit          machine-calls
   (touches,    (the words)      (dispatcher,     (actors, inboxes,  (lists and signals
   and the                       door, act log)   lanes, hub)        processes)
   words)       confined-files   hardened-git   vault-index   agent-undo   vault-document   answer-format
```

The picture is the target. Not built, with the slice that brings each:
`agent-keeper` (S20), `run-plan` and `standing-work` (S22), `model-providers` (S23).
`repository-state` waits with S07 and `agent-facts` with S08, both refused; `agent-status` was not needed by
S09. `turn-engine` holds every conversation over `agent-talk`.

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
| `act-door` | foundation | shared | the catalogue builder and `dispatch`; the door's steps; the proof `Cleared` and the only code that makes it; `Performs` and `Opens`; the act log's writer; the answers kept for a second press; planned, S17: the effect ports' traits and the authority table | any knowledge of a domain: no process rule, no Git rule |
| `actor-kit` | foundation | shared | what every long-lived part is built from. Today: the lane, the word for what is known (`known`) the bound on what may run at once (`slots`) and the owner side of a stream (`stream`). Planned, with the first actor: the one function that starts it, the restart guard and the inbox constructor with its overflow rule; the lease table and the signal hub (with S08, refused) ([concurrency.md](concurrency.md), [events.md](events.md)) | any knowledge of a domain or a source |
| `machine-calls` | foundation | machine | the only code that lists processes, registers an exit notice or signals a process; it implements the process ports | which process should be signalled, or when |
| `agent-talk` | foundation | shared | the words a runner says of its agent to the conversation, and what it is told to do; it stands on nothing but the contract's words; built, S49a | a wire, a program's name, a rule |
| `agent-status` | rule | machine | the resolver: observations in, status out | a clock, a file |
| `turn-judge` | rule | conversations | the judge: a request, the mandate of its turn and the facts of the moment in; allow once, refuse or ask the person out. The one line of each tool, the budget of removals, the mandate and its narrowings, and the proof `JudgedAllow`; built | a file; a fact it was not handed, such as where a path leads or whether an undo is ready; the page's wording |
| `run-plan` | rule | standing-work | a plan's shape and the supervisor's transitions as pure functions | a timer, an agent |
| `agent-programs` | rule | agent-setup | one adapter per agent program ([ai-extension.md](ai-extension.md), section 2.5): one file each, one list, and careful answers for a program with no recording; built for a conversation and its requests | a process start: it describes one, it never runs one |
| `model-providers` | rule | conversations | the `Provider` enum, whose one match returns each provider's row, and one module per dialect ([ai-extension.md](ai-extension.md), section 2.6) | a network call, a key |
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

- Against B. A domain's act must name `Cleared` and `Performs` to be written at all. If
  those lived in a service crate, every domain crate with an act would depend on a service crate,
  which the edge rule refuses in words that already exist: "services meet through a fact, a
  composition or a port, never a dependency" (VERIFIED `family_boundary.rs:1045-1047`).
- Against C. Inside one crate every module can reach a `pub(crate)` constructor. With 51 modules and
  3.5 MB in that crate then (N18, N22), "only the door makes a proof" would be a convention there,
  not a fact. In its own crate the constructor is private and the compiler holds it.
- Against D. The words are needed by every rule crate, which must stay pure. The door owns a file and
  a writer. One crate for both gives every rule crate a file-owning dependency and rebuilds
  everything when the door's inside changes.
- For E. A foundation crate may own one store: `agent-undo` and `vault-index` do today (core spec
  3.1). `act-door` owns the act log and knows no domain, which is that kind's definition.

**What follows for the two crates.** `Act` itself (a name and types) is a word and lives in
`atlas-contract`. `Performs`, the effect ports' traits and the proofs live in `act-door`, because
their signatures name the proofs. `machine-calls` depends on `act-door` so that its signal function
can take the door's proof; an edge between two foundation crates is allowed.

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

- Against A. Eleven pairs of modules depended on each other in both directions, `git`↔`vault`
  and `git`↔`llm` among them, and nothing reported a twelfth (N18; untied by S31).
- Against B. An order between domains is a judgment that changes, and each listed edge lets a test of
  one domain need the other's world. The rule crates have such a list, and it
  has grown (`stands_on` in each manifest). Service crates have no edge between them, and the test allows none.
- Against C. A crate that depends on every domain is rebuilt by every change and is edited by every
  act's author: it is the 293-name handler list again (N1), with 198 changes in 30 days to one file.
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
    operations/       one file per operation, with its tests beside it, and
                        generated_types_tests.rs: rewrites or compares this domain's page types
    present.rs          the present: the plain data the owner publishes
    owner.rs            the actor: its inbox, its lanes, when a revision rises
    ports.rs            traits for everything this crate needs from outside
```

**Evidence.**

- Against B. The core spec planned `src-tauri/src/commands/<domain>.rs` (core spec 3.5). A folder of
  every domain's commands is one more shared place to edit; the per-domain list replaces it.
- A service crate has no folder that touches the outside, because the lint file already forbids it
  the whole crate (core spec 9.1; VERIFIED `family_boundary.rs:578-731`). It asks through `ports.rs`,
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

### 4.4 The app crate has five named places, and everything else leaves it in crates that stand side by side

**Problem.** The app crate was where rules stopped: any of its 51 modules could use any other.

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep today's**: no rule inside the crate | − | 0 | ++ | −− | − |
| **B. Split the whole app crate into crates first, then build** | + | 0 | −− | + | −− |
| **C. Named places for new code, four at first and five since S35; the modules of then on a legacy list; their edges a ratchet; a family leaves when its slice needs it** (chosen until 2026-12-25) | + | 0 | + | + | + |
| **D. The places of C, and the modules leave in a set order, each whole, after what guards them has moved** (chosen) | + | 0 | 0 | ++ | ++ |

```
src-tauri/src/
  lib.rs            the root: builds the owners, calls each `register`, fills the ports, installs the transports
  app_shell/        the window, the tray, menus, the updater, and every shell command
  transports/       one file per transport: page (the invoke handler), turn socket, notice socket, deep link …
  compositions/     modules that join two domains; they do not name `tauri`
  features/         the Rust side of each small feature, one folder and one line of `features.rs`
```

| From ↓ may use → | `app_shell` | transports | compositions | domain crates | `act-door` |
|---|---|---|---|---|---|
| **root** (`lib.rs`) | yes | yes | yes | yes | yes |
| **`app_shell`** | — | no | no | what the root lends (T24) | yes: the door is opened here |
| **transports** | no | — | no | no | yes: they call `dispatch` and nothing else |
| **compositions** | no | no | — | what the root lends (T24) | yes |
| **features** | the window's name | no | no | `atlas-contract`; what only reads joins the short list `MAY_USE` with what it is for (T18) | yes: operations of every kind |

Nothing but the root names a feature, and it does so by the list alone. No feature names another. Its whole
folder is read: only a fetch or an act may wait on a disk or a program, and only an act changes a file, in its `perform` (T8). *Why a
place and not a crate for each:* a small feature is mostly glue to the window, so a crate would need a port
for it, and its manifest, its member line and its dependency line are three more places to edit and to undo.
One that is large and needs nothing of the window is a crate of the feature's name, which its folder hands on
(`features/gray_area.rs`).

**Evidence.**

- Against B. The working rule of the core spec is that a part is built by its first user (core spec
  2). Moving 3.5 MB before any feature needs it is months with nothing a person can see, and the
  move itself is what would collide with 2,276 merges a month (M12).
- Against waiting, as C did. In the 14 days to 2026-12-25 the crate went from 93,869 to 276,358 lines, tests
  included, and 88 % of its net shipped growth came in new files inside listed modules, which no rule sees.
- For C's places. The same shape already works one level up: the page's layers are held by
  `layer-import-directions` and a same-layer ratchet (`tests/contract/architecture/`), and the
  crates by `family_boundary.rs`. The app crate was the one level with no such test; T17, T18, T20, T24 and R11 are it now.
- A transport that may call only `dispatch` keeps an act (invariant I2) from being reached around the door inside the app crate: no
  transport can reach a domain around the dispatcher.

**Growth inside a module** is held once its crate stands: an area crate of more than 30,000 lines with its tests takes no new
file; edits always pass (T26). The first crate over it spoke with agent programs, and the slice that cut it built the rule.

**No legacy list.** Every shipped module at the top of the app crate is one of its four named places, or T20 fails with "a
new domain starts as a crate: `pnpm operation:new -- --domain=<new>`". No place names another, in whatever way it is spelled,
through a name the root passes on too (R11). There is no list of exceptions, so nothing waits to be emptied. Until
2026-12-26 the lists `modules` and `edges` named what was left from before; what they held last went into the
shell (the updater, the system calls, the window's checks) or is named by its crate.

Neither rule sees through a function defined in `lib.rs` and called as `crate::name()`, so define none there. The root
passes in what one place needs of another, and what a crate needs of the app: the grants' way to find a repository, who
hears of a changed folder, what deletes the search index of one taken off the list, and the folder and tools of a model's turn (`vault-agent/src/llm/folder_side.rs`).

**One front door.** The `use` lines of `src/lib.rs` are the one place where the app names a crate cut from it, found by
`kind = "area"` in its manifest. Every other file, its tests too, asks through what the root lends (`crate::vault`), never
for the parts there for the root to wire, and never under a second name; of `agent-setup`, which deletes sign-ins and reads secrets, for nothing at all (T24).

**The crates.** They stand side by side on a few small low ones, and not in a line (since 2026-12-25). Lines are shipped Rust
lines on 2026-12-26, tests left out, all counted one way. The last column is the share of the app's lines that an edit there compiles again when the app is
built. The names are working names, settled as each leaves. A dash: not measured.

| Crate | Modules, whole unless files are named | Shipped | Stands on | Share |
|---|---|---|---|---|
| `model-calls` (left) | `llm` without `agent_turn` and `folder_side`, `llm_audit`, `secrets` | 9,548 | foundations | 85 % |
| `granted-vault` (left, then cut inside) | of `vault`, the grants, every read and write of a file, the watcher and the taking of a folder off the list; the row below was in it when it left | 7,771 | foundations | 79 % before the cut |
| `vault-search` (cut from `granted-vault`) | the search index of a folder and its vectors: `index`, `vectors` | 3,742 | `granted-vault`, `model-calls` | not measured |
| `git-calls` (left) | of `git`, the runs of Git the app starts, which repository a folder is in and whose turn it is to change one: `runner`, `repo`, `base_line`, `changed`, `classify`, `own_commit`, `kept_indexes`, `turn`, `code_sources`, `repository_commit/running`, `worktree_places` | 2,843 | `granted-vault` | 70 % |
| `connected-code` (left) | `harness_source`, `code_reader`: checked reads inside the connected code folder | 1,008 | `granted-vault` | 57 % |
| `vault-archives` (left) | `agent_undo`, the two archives and `task_baseline` | 1,299 | `granted-vault` | 6 % |
| `git-review` (left, then cut inside) | of `git`, what changes the repository: commit, discard, restore, push and pull, and the changed files; the four rows below and the name and email of a commit, now in `git-accounts`, were in it when it left | 10,394 | `shown-changes`, `git-calls`, `granted-vault` | 29 % before the cut |
| `shown-changes` (cut from `git-review`) | what a change shows and what stays withheld: `changes`, `passages`, `withheld`, `held_files`, `unseen_edits` | 3,333 | `git-calls`, `connected-code` | not measured |
| `document-recheck` (cut from `git-review`) | whether a document still says what its code does, and its dates: `recheck`, `evidence`, `kept_dates`, `summary_freshness`, `history` | 4,684 | `shown-changes`, `git-calls`, `connected-code`, `granted-vault` | not measured |
| `git-history` (cut from `git-review`) | what was done before and whether a folder has a history: `briefing`, `releases`, `commits`, `incoming`, `repository_history`, `enclosing`, `setup`, `status` | 6,660 | `shown-changes`, `git-calls`, `granted-vault`, `model-calls` | not measured |
| `stopped-merge` (cut from `git-review`) | `merge_stop` | 3,940 | `git-review`, `shown-changes`, `git-calls`, `granted-vault` | not measured |
| `branch-acts` (cut from `git-review`) | new on 2026-12-28: a branch made or gone to, and changes put in a stash and brought back: `switching`, `stashes` | 2,319 | `git-review`, `shown-changes`, `git-calls`, `granted-vault` | not measured |
| `git-auto-pull` (cut from `git-review`) | new on 2026-12-29: `main` moved forward by itself where a person switched that on: `rules`, `schedule`, `checking` | 1,962 | `git-review`, `shown-changes`, `git-calls`, `granted-vault` | not measured |
| `git-accounts` (cut from `git-review`) | the name and email of the next commit, and since 2027-01-02 the accounts a person registered and which one a repository works under: `identity`, `choosing`, `standing`, `kept` | 3,997 | `git-calls`, `granted-vault` | not measured |
| `source-library` (left) | `library`, `project_source` | 4,937 | `git-calls`, `granted-vault` | 8 % |
| `workarounds` (left) | `workarounds`, and `fix_folders`, what an agent of a fix is held to | 5,063 | `git-calls` | 18 % |
| `vault-agent` (left) | `vault_agent_tools`, `jev`, `agent_setup`, and of `llm` `agent_turn` and `folder_side` with the commands of a ticket and of a connection's check; the question about sources went to `git-review` | 10,865 | `git-calls`, `granted-vault`, `model-calls` | 11 % |
| `agent-harness` (left) | `harness_improve`, `harness_scopes`, `agent_files`, `work_year` | 12,309 | `git-calls`, `connected-code`, `granted-vault` | 12 % |
| `work-screen` (left) | `work_status`, `harness_conflicts`; since S41 the reading of the worktrees, the branches that collide and the one `register` | 1,905 | the six below, `git-calls`, `connected-code`, `granted-vault` | 17 %, whole |
| `agents-at-work` (from `work-screen`) | the agents and their processes, the repository a caller names and its worktrees as Git lists them | 1,609 | `git-calls`, `granted-vault` | — |
| `session-reading` (from `work-screen`) | `agent_sessions`, `step_trail`, `command_line` | 6,387 | `agents-at-work`, `git-calls` | — |
| `worktree-files` (from `work-screen`) | `activity`, `file_pulse` | 2,016 | `agents-at-work`, `git-calls`, `granted-vault` | — |
| `build-output-clearing` (from `work-screen`) | `build_output` | 2,553 | `agents-at-work`, `git-calls` | — |
| `worktree-cleanup` (from `work-screen`) | `cleanup` | 2,204 | `agents-at-work`, `git-calls`, `connected-code`, `granted-vault` | — |
| `computer-load` (from `work-screen`) | `load`, `process_signal`, `dev_server_stop` | 2,307 | `agents-at-work`, `git-calls` | — |
| `agent-setup` (left inside a crate that spoke with agent programs, which is gone) | having one ready: `install`, `isolation`, `detection`, `listed_agents`, `runtime`, `agent_process`, `connectors` | 5,951 | `granted-vault`, `model-calls` | not measured |
| `gray-area` (left) | `gray_area` | 2,186 | `document-recheck`, `git-calls`, `granted-vault` | 6 % |
| `vault-screens` (left) | `open_vault`, `source_search`, `source_text`, `organization` | 9,480 | `document-recheck`, `git-calls`, `granted-vault` | 12 % |
| `automations` (left) | `automations` | 703 | `agent-harness`, `vault-screens`, `git-calls`, `granted-vault` | 6 % |

*Why side by side.* The first plan put ten of eleven crates in one line, the shape that gains least. What made the line
was thin: `acp` stood on all of `git` for `find_repo_root`, which itself needed 47 files for a check of three lines. So the shared
parts go down first, and `work_status` is told by the root which agents are hosted, through a trait it already has. The landed
changes of 14 days, replayed over lines:

| | In a line | Side by side |
|---|---|---|
| app lines compiled again when the app is built, median | 130,306 | 41,835 |
| the same, three quarters of the changes stay under | 150,813 | 150,765 |
| the longest line of crates that wait for one another, median | 119,565 | 32,189 |
| **every crate of the workspace counted, median** | 176,075 | 176,027 |
| **the edited crates alone with their tests, median** | 54,867 | 55,190 |

The last two rows are what it does not buy: 108 of the 175 changes also edit a crate beside the app, and an edit loop that tests one crate
is as long either way. It pays when the app is built, and it lets areas leave without waiting for `git`. These are lines and
not seconds; the first crates that left this way are measured below. Known practice agrees:
[how a large Rust workspace is laid out](../research/2026-12-25-how-a-large-rust-workspace-is-laid-out.md).

*What holds it.* The edges between area crates stand on one list that only shrinks: `area_edges` in
`src-tauri/shrinking-lists.toml` (R17), written once with the edges of the crates still to leave. Where the table has an edge
that the list does not, the list holds. A dev-dependency that closes a circle is refused too, as Cargo would build that crate twice.

A crate cut out of an area states `cut_from = "<that area>"` in its manifest, and names the area that left the app, never another part.
Its line may join the list where the area already had that edge, or inside the area; an edge to a third area is refused as before. The
edges between the parts stand on the list one by one, and no two parts, nor the area and a part that stands on it, may stand on each other.

There is no crate for the helpers under them: each went, or goes, to the foundation crate that keeps its
kind. The walk of an open folder and the writes in it, the long spelling of a Windows path and the text of
a hash are in `confined-files`, `coded_error` is in `atlas-contract`, what hides a console window, reads
what a program printed and finds the home folder, the terminal profiles below it and the server beside the app is in `machine-calls`, and the pool that waits on a disk is in `actor-kit`; `command-pool` runs it on the runtime Tauri started. RFC 3339
text is in `rfc3339-time`, a foundation crate of its own: five of the areas use it, it needs a library, and `iso-time`
takes none.

The app keeps its named places, the updater and the window's checks: about 10,700 lines. *Git review*, *work screen*,
*granted-vault* and *agent hosting* were cut again inside (S41). With its tests the largest area crate is `agent-harness`, at about
25,900 lines, then `git-review`, at about 24,800.

*What an area with an `AppHandle` needs.* A `build.rs` that calls `src-tauri/app_manifest.rs`, as that of `granted-vault`
does. The app's Tauri features bring menu code that a Windows program can load only with the app's manifest, and without
it the crate's tests stop before the first one. `family_boundary.rs` refuses an area that lacks it.

*Why this order.* Nothing leaves before what it stands on: `granted-vault`; the thin edges; `git-calls` and `connected-code`; then the
areas on them, two at a time, since each edits the same shared lists; `agent-setup`, `gray-area` and `vault-screens`; `automations`.
Then the cuts inside. `model-calls` was first because the others stand on it, not for its gain.

*What it buys, measured.* One changed line to a built test program, on an M5 Pro, the second and third of
three rounds, which agree (the last row: the second of two):

| Changed in | Lines with tests | Seconds | Thousand million instructions |
|---|---|---|---|
| the app (`git/runner.rs`) | 276,358 | 8.1 | 101.8 |
| `organization-documents` | 27,048 | 0.8 | 9.9 (90 % less) |
| `vault-document` | 12,508 | 0.5 | 6.0 (94 % less) |
| `worktree-conflicts` | 2,552 | 0.3 | 2.3 |
| `confined-files`, then the app | — | 11.2 | 256 |

So a crate of about 27,000 lines is small enough, and more crates than these buy little. *Git review* and *work screen* were far
above it and were cut inside for that (S41). The last row is what this does not better: a change to what everything stands on
compiles all of it again, today and after.

*Weighed and left.* The crates in a line (above). `git` cut inside before it left: once `git-calls` stood only two crates needed the
rest. About 50 to 120 crates
with ports (90 % fewer lines at the median, for 85 names behind ports and a grant cut in two); many thin rule crates under glue (45 % of later changes stay inside one, against 64 % for today's
modules); no cut and fewer compiles only.

**What must be the same after each step.** This stands above any number: a step that breaks a row is not taken.

| The same | Held by |
|---|---|
| what the app does | the commands and operations with their names, inputs and answers; a walk of the moved part |
| stored data | no format, path or keychain name changes in a move |
| rights | nothing new can make a `GrantedVault`; every refusal of the app's `clippy.toml` holds where the code now stands; the same paths count as a security surface |
| the tests | each by its name, with the new crate before it; run on the same systems |
| a build from nothing, start and size | against one fixed starting point, not the step before |
| reading | no port for one caller and one filler; no crate without a plain name |

A move changes paths and visibility only; an edit is another pull request. A step can be taken back alone while
nothing later stands on it; after that they come back last in, first out.

**Would make us switch.** The pilot, `model-calls`, passed: 8 % of the app's instructions for one changed line, and 0.8 % more for a
build from nothing. `git-calls` was the next test: if one changed line in `document-recheck/src/recheck.rs` and a build of the app were not
cheaper than before it left, the order would stay and no more small crates be made. On 2026-12-26 it passed, by little: 64.2 to
61.4 thousand million compiler instructions (medians of three, 4.4 % less), with `granted-vault` out in the same comparison, so
its own share is unknown. A build from nothing more than 5 % dearer than before S38 stops the series, and on
2026-12-26 it did: 6 % for the app, 20 % for the tests after it ([migration.md](migration.md), "How S38 to S41 are judged").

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
| an agent program, a model provider | its file and its line of `PROGRAMS` in `agent-programs`, its row in `model-providers` | T11 to T13; `agent-programs/tests/third_program.rs` says what one costs |
| a small feature that may leave again, with or without a Rust side or a panel on the map | its own folders and two lines, by [small-features.md](small-features.md) | the type check, knip, T1, T8, T18, T25 and `feature-list.contract.test.ts` |
| something of the app itself that needs the window or the tray | `app_shell/` | T16: `shell_commands` of `shrinking-lists.toml` names it |
| a new way for a caller to reach Atlas | `transports/`, and a row in [acts.md](acts.md)'s table of transports | I3 |
| a new domain | a new service crate from the scaffold | T20 refuses a module beside the named places |

## 6. Size and shape rules

- **One operation, one file.** A file under `operations/` holds one (T3).
- **Files over 800 lines** are a reviewer's question, not a gate (R-SIZE-1): `architecture.md` forbids
  splitting a file for its length alone, and `pnpm review:facts` says which files crossed the line.
- **A generated file is per domain**, never one for the app ([ai-extension.md](ai-extension.md),
  section 3).
- **A crate is added by its first user.** No crate in section 3 is created empty.

## 7. The programs and the page

Atlas is one service in four programs and one bundle. Each has one place in this structure.

| Part | What it is | What it may link | How it reaches the rest |
|---|---|---|---|
| **The app process** | the Tauri program; the root, the five named places of 4.4, every service crate | everything in section 3 | it owns the window and every fact; the other parts reach it only through a transport of [acts.md](acts.md), section 6 |
| **The page** | the Vite bundle the window shows | its generated types and the one client of [detail/page-joint.md](detail/page-joint.md) | `invoke` through the dispatcher; signals through one listener. It renders, holds what the person is doing (a selection, an open panel, a draft before it is sent), routes and words. It never computes a fact, reads a note or holds a second copy of an owner's present |
| **The tool server** (`ontology-atlas-mcp`, crate `mcp-server`) | the program an agent starts for vault tools; shipped inside the app bundle beside the app (`tauri.conf.json:51-53`) | the vault crates it links today (13 of them), `confined-files`, `atlas-contract` for the turn socket's messages; no service crate | an outside agent speaks MCP to it over standard input. It writes vault files itself, through `confined-files` and R-PERS-3's expectation, because the app may not be running; inside a hosted conversation it also forwards turn tools over the turn socket (acts.md 6). `mcp/src/index.js` only starts it. It is not behind the door: I2 and I6 bind the app process. Its writes keep their own contract, already in force: the person's consent before a write, R-PERS-3's expectation, all or nothing (`confined-files`), then one line in `activity.jsonl`; the changed Markdown in Git is the record, so a crash between the write and that line loses no truth |
| **The keeper** (`agent-keeper`, S20) | one small program per hosted agent | `atlas-contract`, `actor-kit` | the keeper wire ([processes.md](processes.md), 6.3) |
| **Build programs** | `site-data` and the generators | what they generate from | they run in a build, never on the person's computer, and ship nowhere |

There is no command-line program. A person reaches Atlas through the app, an agent through the
tool server. If one is added, it is a transport with a caller kind of its own and a row in acts.md's
table of transports, and it links what the tool server links; no other rule changes.

*Why the page's side is here.* (a) The page's whole architecture in `docs/ARCHITECTURE.md`, this
package Rust only: the reply's shape, the generated types and what the page may hold are then
decided in two places, which is how today's 269 direct `invoke` lines and the page's own copies of
facts came about (N1, N8). (b) The whole page here: routes, its layers and its words are the page's
own matter and change with screens, not with seams. (c) Chosen: the joint is decided once, on both
sides, in this package; the page's layout stays where its readers look for it, and points here.

## 8. Each port on each operating system

Atlas ships on macOS, Linux and Windows. A port is one trait with one implementation per operating
system, in a foundation crate; nothing above it knows which. A port with no implementation on an
operating system answers `Unknown(NoSource)` (R-STATE-6, in
[state-and-recovery.md](state-and-recovery.md), section 4).

| Port | macOS | Linux | Windows |
|---|---|---|---|
| process key: id and start time | `pbi_start_tvsec` (`machine-calls/src/process_key.rs`) | `/proc/<pid>/stat` field 22 and `btime`, with the tick rate read from `sysconf(_SC_CLK_TCK)` rather than assumed to be 100 (the same file) | `GetProcessTimes` (the same file) |
| signal by key | read the start time, then signal; a window of one system call remains, closed by the exit notice's registration on the same key | `pidfd_open`, compare, `pidfd_send_signal` on the same descriptor: no window | `OpenProcess`, compare, end through the same handle: an open handle stops the id being reused |
| exit notice | `kqueue` `EVFILT_PROC` `NOTE_EXIT`; the lease owns the registration | a `pidfd` becomes readable at exit | the process handle, waited on by the runtime; dropping the lease unregisters and closes it |
| ending what a program started | its process group | its process group | **one job object per started program**, closed to end every process in it; the Git runner and the agent start both use it |
| a graceful end | the terminate signal, then Q22 | the same | none for a console program: the first End is the hard end, and the button says so before the press |
| the peer of a local socket | `LOCAL_PEERTOKEN`, which pins one process | `SO_PEERPIDFD` (Linux 6.5 and later), else `SO_PEERCRED` and the start time | a named pipe's client process id, opened as a handle and checked for membership of the agent's job object |
| "under the agent" | parent links in the process table | parent links in `/proc` | membership of the agent's job object; Windows parent ids are not kept current and prove nothing |
| the awake clock | [detail/joints.md](detail/joints.md), J15 | [detail/joints.md](detail/joints.md), J15 | [detail/joints.md](detail/joints.md), J15 |
| file notices | FSEvents | inotify; reaching the watch limit is the gap `Overflow` and a full read each pace | `ReadDirectoryChangesW`; a lost batch is the gap `Overflow` |
| a flushed line | `F_FULLFSYNC` (M14) | `fsync` ([detail/joints.md](detail/joints.md), DC3) | `FlushFileBuffers`; a folder is not flushed (`durable_write.rs:101-104`) |
| a confined vault write | each path part opened no-follow from held folder handles | the same | the file is opened with reparse points refused, then the open handle's final path (`GetFinalPathNameByHandleW`) is checked inside the granted folder, and the write goes through that handle. The check is on what is written, not on a path opened later |
| the keychain | the login keychain | the Secret Service; a desktop without one has no keeper and says so | the Credential Manager |
| machine load | today's sampler | not read: `Unknown(NoSource)` | not read: `Unknown(NoSource)` |

**Not offered yet, and said so.** On Windows: the turn socket and therefore turn tools in a hosted
conversation, until its pipe peer check exists ("This agent cannot use Atlas's tools on Windows
yet", in the conversation's header); the keeper, so conversations end when Atlas closes. On Linux,
the AppImage runs from a mount that goes away when the app exits, so the keeper is copied to app
data before it starts, as the tool server's stable copy already is (`vault-agent/src/agent_setup/stable_copy.rs`).

*Why one job object for every started program on Windows.* (a) `taskkill /T` as today: it follows
parent links, which miss a grandchild whose parent has ended, and a timed-out Git read kills nothing
(`git/runner.rs:202-203`). (b) A job object for agents only: Git keeps a slot of Q4 held for as long
as a stuck Git runs (concurrency.md 2.3). (c) Chosen: one mechanism, in `machine-calls`, used by
every start. *Would make us switch:* a program Atlas must start that refuses to run inside a job.

*Why the Windows vault write is checked after the open.* (a) Port the Unix walk by handle: Windows
has no `openat`, and doing it through `NtCreateFile` relative handles is native code no other part
needs. (b) Keep today's path check, then a separate open: a link swapped between the two is
followed (`granted-vault/src/write.rs:197-205`). (c) Chosen: refuse reparse points at the open, then check the
handle itself. *Would make us switch:* a write that passes the final-path check but lands outside
the granted folder, which the planted-junction test of S27 tries.

## 9. What would change a decision here

| Decision | What would change it |
|---|---|
| Whether building and testing an operation in a small crate is faster than in the app crate, and by how much | measured in S04 ([quality-and-budgets.md](quality-and-budgets.md) 1.1): 0.6 s against 11 s from one changed line to a green check. A domain crate that takes as long as the app crate would reopen it |
| Whether a composition becomes a crate | core spec 3.4, unchanged: the day a second program needs one |
| Whether `actor-kit` should be two crates (actors; lanes and the lease table) | the day a program needs one without the other |
