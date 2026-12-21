---
title: Atlas core architecture for every screen and domain
doc_type: spec
status: superseded
superseded_by: [docs/architecture/README.md]
area: architecture
date: 2026-12-01
decisions: [b6aa98bb-dbd1-4ab4-9d92-86d7fcd5e2e5]
---

# Atlas core architecture for every screen and domain

> Superseded on 2026-12-22 by [the architecture package](../architecture/README.md), whose README section 6 says where each section went.

**In one minute.** Atlas is about to grow in two directions: agent terminals inside Workshop first,
and bots a person makes later. This document gives the one structure both are built in, so that
neither becomes a second app inside the app. It answers the
[problem definition](./2026-12-01-atlas-core-problem.md) and is ordered into work by the
[slice plan](./2026-12-01-atlas-core-slices.md).

- Thirteen domains place every crate, every app folder and every route. Each fact has one owner.
  Crates come in three kinds, and only the kind that holds state may not depend on its peers
  (section 3).
- One contract between Rust and the page, grown from what the open folder already merged: one table
  of names, generated TypeScript, typed fakes. Commands stay ordinary Tauri commands; the app gets
  no RPC layer of its own (section 5, and 5.11 for the argument).
- Workshop terminals, first version: the person's own agent tools run in terminals inside the app,
  every start is a press, and the agents end when Atlas quits. Each terminal's memory has a hard
  ceiling, 10 MiB a session and 410 MiB for forty. A row says in one line what the agent is doing or
  why it waits, from the agent tool's own hooks, and says so when Atlas cannot tell (sections 3.7
  and 7).
- The next step lets agents survive a quit, through a small separate program, proven on two betas
  (7.9). Conversations then move to Rust as one turn engine, and bots are built on that (section 8).
- Every promise about memory, CPU and idle work is a budget in bytes or counts with the slice that
  must meet it (section 18), and one table says how each quality is held (section 19).
- This document approves no screen by itself. The Workshop terminals spec, decision record 1 and the
  written exception are the next slice, P0 in the [slice plan](./2026-12-01-atlas-core-slices.md);
  section 14 lists every record and spec the structure needs.

Marks used below: **MEASURED** (counted or measured for this design, dated 2026-12-01), **VERIFIED**
(read at the named place), **PRIOR** (measured by an experiment E*n* or by a reviewer's probe),
**ASSUMED** (listed in section 16). The experiments and probes are kept outside the repository;
their numbers are quoted here. "Problem 3.4" points at a row of the
[problem definition](./2026-12-01-atlas-core-problem.md).

## 0. Words

One word per thing, so that no two domains share one (problem 3.13).

| Word | Meaning |
|---|---|
| **Page** | the WebView and its TypeScript |
| **App process** | the Rust program that owns the window |
| **Domain** | one bounded responsibility with the facts it alone owns |
| **Fact** | something a screen shows that is true or false of the person's computer |
| **Command** | a named question or request with typed input, output and failure codes |
| **Fact sheet** | the facts one part of a screen draws, built in Rust, with the revisions it was built from |
| **Signal** | a small notice that says "this changed": a topic and a number, never content |
| **Stream** | a typed one-way flow from Rust that the page opens |
| **Table of names** | the one list of every typed command and stream, with its types, its calling rule and the written exception it acts under, if any |
| **Door** | one way into Atlas's rules from outside them |
| **Port** | a capability one crate needs from outside itself, written as a trait in the crate that uses it |
| **Composition** | a named module that joins two or more domains, in reading or in an ordered act |
| **Open folder** | the vault one window has open (today `open_vault`; the page's `vault-session`) |
| **Conversation** | a dialogue with an agent that Atlas speaks to through a protocol (today "ACP session") |
| **Turn** | one request in a conversation and everything the agent does until it stops |
| **Mandate** | what one turn may do: who started it, what it may read and write, how each request for permission is answered, its ceilings |
| **Hosted session** | one agent program in a terminal Atlas started (Workshop) |
| **Outside session** | a session the agent tool reports that Atlas did not start (today's Workshop rows) |
| **Start plan** | what the app decides for one hosted session: program, arguments, folder, hook entries, word table |
| **Word** | one closed token a hook sends ("approval-asked"); the only thing Atlas reads from a hook |
| **Status** | what a hosted session tells the person: alive or not, working or not, what it waits for, how Atlas knows |
| **Terminal holder** | the part of the app process that holds hosted terminals and runs each session's fold in the first version; its code becomes the keeper's body |
| **Terminal keeper** | the separate program that will hold hosted terminals so they outlive the app (the next step, 7.9) |
| **Standing job** | work that starts without a press: a built-in round or a person-made bot |
| **Run** | one turn a standing job started |
| **Allowance** | the person's yes, on this computer, to one exact definition of a standing job |

Each new name here was chosen by counting occurrences in the two studied projects (section 15).

**The same things in the words most developers use.** A reader who knows other tools can map the
names above as follows. These are explanations, not names of Atlas's code.

| Here | Usually called |
|---|---|
| Fact sheet | a snapshot or view model the backend builds for one part of a screen |
| Signal | an invalidation event: "refetch this", with no payload |
| Door | an entry point, or trust boundary |
| Port | an interface (ports and adapters) |
| Composition | an orchestrator, or use case, that joins two domains |
| Mandate | the permission policy of one agent turn |
| Start plan | a launch configuration |
| Word | a hook event, reduced to one fixed token |
| Status | the session state shown on a row |
| Terminal holder | the PTY host |
| Terminal keeper | a session daemon that outlives the app |
| Standing job, run | a scheduled job or automation, one execution of it |
| Allowance | a local approval of one exact definition |

---

## 1. The answers on one page

| # | Question ([problem definition](./2026-12-01-atlas-core-problem.md), section 6) | Answer | Section |
|---|---|---|---|
| 1 | What are the domains and who owns each fact? | Thirteen domains that place all 24 crates, all 22 app-crate folders and every route. Screens are not domains. Crates come in three kinds; only the kind that holds state is forbidden to depend on its peers. | 3 |
| 2 | What must survive what? | The page holds a view. The app process holds everything while Atlas is open, in the first version including hosted terminals. Later a keeper holds terminals only. The person's files hold what must outlast Atlas. | 4 |
| 3 | Who may ask for what? | Eleven doors in one table. The guard on what code may do is the lint family and ports the repository already has; the one label with a check is the slug of a written exception. Anything that says "the person consented" is under a keychain-held key. | 4.3, 5.8, 5.9 |
| 4 | How does one agent turn run? | One turn engine in Rust for every runner, under a mandate Rust builds and enforces. Goal 2 is a file that produces a mandate. Built after the first Workshop screen. | 3.8, 8 |
| 5 | How does a change reach every screen? | The owner of a fact numbers its states and publishes a signal. A fact sheet names the topics it was built from. One fan-out on the page. Five roads for data, chosen by size and rate. | 5 |
| 6 | How do the types stay true? | The open folder's merged surface is the seed: one table of names, one revision idea, one generated folder, one staleness rule. Existing commands are typed where they are. Test fakes are typed from the same table. | 5 |
| 7 | What does a session tell the person? | Status: three questions answered separately, a closed list of reasons, and a small table from status to one headline. The table from an agent's words to reasons is data the app sends, not code. | 3.7, 7.6 |
| 8 | How is a screen built? | From fact sheets at two depths. State has four homes on the page and no fifth. | 6 |
| 9 | What keeps it true? | Compile-time rules, checks over `cargo metadata`, the lint family, and counts that may only fall, each added by the slice that first needs it. | 9 |
| 10 | How do we get there? | One track at a time. First a terminal the owner can see and use; then rows that say why; then a beta; then survival; then conversations and bots. | [slice plan](./2026-12-01-atlas-core-slices.md) |
| 11 | What is not built? | Section 12, with what would have to be true to build each. | 12 |
| 12 | Should Atlas use RPC? | It already does at every boundary; no second layer is added. Tauri commands typed in place for the page; a small wire of Atlas's own for the keeper; the two JSON-RPC boundaries stay; a dispatcher is generated the day a second caller exists. | 5.11 |
| 13 | What does it cost in memory, CPU and energy? | Measured. Rust-side costs are small and flat; what costs is what is kept, so history is capped, the page holds one terminal at a time, nothing polls, and each budget is a count check owned by a slice. | 18 |
| 14 | Was everything else considered? | One table of quality attributes: reliability, integrity, start-up, size, load, accessibility, localization, testability, observability, upkeep, portability, upgrade. Each row has a decision, its evidence, a check and a slice. | 19 |

---

## 2. Principles

Nine. Each traces to a problem and can be shown false.

1. **One owner per fact.** A fact is read from the world by one Rust module and kept by one. *From*
   3.9, 2.8. *False when* the count of files that read a listed fact outside its owner rises, or two
   stores hold one choice.
2. **A rule that guards the person's files, money or consent runs in Rust and holds with no page.**
   *From* 2.4, 2.5, 2.6. *False when* its test stops passing once the page-side check is deleted.
3. **A thing lives in the process whose lifetime it needs, and in no longer-lived one.** Watching
   and polling that exist only to draw a screen run on a lease the visible page renews; work the
   person allowed is governed by its allowance. *From* 1.4, 1.5, 2.2. *False when* a run stops
   because the page reloaded, a watcher outlives its lease, or the keeper links a scheduler.
4. **Notices, facts and content travel on separate roads.** A signal carries ids and a number. Only
   a content road carries the person's text or bytes. *From* 3.4, 1.7. *False when* a planted marker
   from a terminal or a note is found in a signal, a fact sheet, a log or a tool reply.
5. **Every stream starts with the present and then carries changes.** No event log; nothing is
   replayed. *From* 3.5, 1.4. *False when* a reopened stream's first item is not a full present
   state.
6. **Written once in Rust, generated for TypeScript, added to and not changed.** *From* 3.1 to 3.3,
   3.14. *False when* a contract type changes without the generated file changing in the same
   commit, or a wrong call or a wrong fake compiles.
7. **Every way in is a named door; code can do only what its crate was handed.** A crate that holds
   rules cannot name a file or a program; it gets a port. *From* 1.7, 2.10, 3.10. *False when* a
   caller reaches past its door in a test, or a family crate compiles with a direct file or process
   call.
8. **Domains meet through facts first, a named composition second, a port third. Screens never call
   each other.** *From* 3.7, 3.8, 2.3. *False when* a service crate depends on another service
   crate, a view imports a view, or the shell imports a feature in order to relay.
9. **Unknown is a state, and it is bounded.** A screen may say what Atlas does not know. It may not
   say "fine", "nothing left" or "needs you" without evidence, and "cannot tell" has a stated end.
   *From* 1.8, 1.10, 1.11. *False when* a result type has no value for "unknown" where the source
   can be silent, or the bound of 3.7 is broken on a scripted trace.

One working rule beside them: **a part is built by its first user.** No boundary, crate or check is
created ahead of a caller.

---

## 3. Domain map

### 3.1 Three kinds of crate

The rule that matters separates crates by what they hold, and it is stated in the repository's own
terms. `confined-files/tests/family_boundary.rs` already sorts every workspace crate into three
groups: four **owners** that may open a file or run a program themselves, the **family** that
carries one lint file forbidding exactly that, and the app. This design keeps that sorting and names
it.

| Kind | Holds | May depend on | Crates |
|---|---|---|---|
| **Foundation** | the only doors to the outside, and shared vocabulary | nothing but each other | the test's four owners: `confined-files` (opens files inside a granted folder), `hardened-git` (runs `git`), `vault-index` and `agent-undo` (each keeps its own store on disk); vocabulary: `answer-format`, `vault-document` (the schema). New: `atlas-contract` (vocabulary); `session-terminals`, which joins the owners as the only crate that opens a terminal, starts a program in it or signals one |
| **Rule** | pure rules over what foundation hands them; no state between calls; carries the family's lint file | foundation, and other rule crates along the edges listed below, a list that only shrinks | the 17 others of today; new: `session-progress`; with the keeper, `keeper-protocol` |
| **Service** | state that lives while the app runs, and the topics that announce it; carries the lint file | foundation and rule crates; **never another service crate** | new: `hosted-sessions`, `repository-state`, `turn-engine`, `standing-work` |

Programs compose the rest: `ontology-atlas` (the app: the shell, compositions, and the domain
folders that have not moved yet), `mcp-server` (the tool server), `notice-helper`, later
`terminal-keeper`, and the test-only `stand-in-agent`. The register states this as a fourth kind,
`program`, and gives crates that belong to no one domain (`answer-format`, `mcp-server`) the domain
`shared` (record `4ad7e639`); `confined-files`, like the app's `confined_files.rs`, is in Vault.

**Stated against today's crates** (MEASURED `cargo metadata`; PRIOR a reviewer's own count). With
all 24 crates placed, the rule-to-rule edges are eleven, and they are the frozen list:

- `vault-validation` → `build-depth`, `meaning-findings`, `source-scan`
- `project-meaning` → `ontology-graph`, `project-source`
- `build-depth` → `repository-survey`, `source-reads`, `source-scan`
- `source-reads` → `repository-survey`, `source-scan`
- `repository-survey` → `source-scan`

Four of them cross a domain (the first line, and `project-meaning` → `ontology-graph`); seven stay
inside Connected source. (`agent-undo` → `vault-index` is an edge between two foundation crates and
is simply allowed.) A new rule-to-rule edge needs a line in the list and a reason in the pull
request. No service crate exists today, so the rule that matters starts green and has no exemption
list.

**One test holds it, not two.** `family_boundary.rs` already fails for any workspace crate it does
not know ("classify it as an owner, a family crate or the app"). The check "who may depend on whom"
(9.2) is built as an extension of that test. Each crate's manifest states its kind and its domain
(`[package.metadata.atlas]`), and the test reads them from `cargo metadata`, so the register of 3.2
is generated and cannot drift from the crates. Because every new crate must be registered there,
**that file belongs to the integration's lead**, like the workspace list
([slice plan](./2026-12-01-atlas-core-slices.md), section 1).

### 3.2 The domains

"Today" places every workspace crate and every folder of the app crate. "Target" says what moves and
which slice moves it; where it says "stays", the family is typed where it is (5.7).

| Domain | Facts it owns | Today | Target |
|---|---|---|---|
| **Vault** | the open folder: documents, the graph, findings, map positions, search answers, saved constellations, the vector index; every edit of a note | crates `vault-document`, `vault-edit`, `ontology-graph`, `vault-validation`, `vault-index`, `map-layout`, `name-match`, `saved-constellations`; app folders `open_vault/`, `vault/`, `llm/embed/` (the vector index and its worker, 10,443 lines), `confined_files.rs`, `directory_handles.rs` | the in-flight spec finishes it in `open_vault/`; joins signals with that spec's slice 3 (C3) |
| **Library** | sources and imports, wiki pages and the rules a page must meet, drafts waiting for review, collections | crates `wiki-pages`, `document-absorption`, `raw-source-text`; app folders `library/`, `planning/`; page rules in `src/features/library/` | page rules move to `wiki-pages` with B1 and the in-flight spec's slice 4 |
| **Organization** | an organization folder's documents (units, roles, systems, work, decisions, commitments, goals), the claims on them with their quotes, the signals a script computes from them, a person's rulings, the read log | crate `organization-documents`; app folder `organization/` | stays; the door and screen slices of `docs/specs/2026-12-04-organization-folders.md` wire it |
| **Connected source** | the code folder a project node describes: the binding and its read grant, what the code says (survey, exact reads, scan), what the map still lacks against it, findings, the meaning analysis and its archive | crates `project-source`, `source-scan`, `source-reads`, `repository-survey`, `build-depth`, `meaning-findings`, `project-meaning`, `analysis-archive-format`; app folders `project_source/`, `code_reader/`, `gray_area/`, `meaning_transition_archive/`, `analysis_archive.rs` | stays; typed in place when Projects or the code reader next changes |
| **Repository** | one Git checkout: worktrees, branches, status, history, change lists, pull-request and CI facts; creating and removing a worktree | `hardened-git`; app folder `git/` (14,732 lines, 41 commands); `work_status/worktrees.rs`, `activity.rs` | service crate `repository-state`, a rewrite that knows nothing of agents (C1); `git/` typed in place |
| **Hosted sessions** | sessions Atlas started: their status (3.7), their terminals | nothing | `session-progress`, `session-terminals`, `hosted-sessions`, `notice-helper`, and the terminal holder in the app crate; later `keeper-protocol` and `terminal-keeper` (section 7) |
| **Machine** | the person's own processes and load; outside sessions; leftovers | app folders `work_status/` (7,538 lines, exceptions three, five, six, nine), `system_calls/` | stays; on the lease with C1 |
| **Conversations** | a dialogue with an agent through a protocol or an API key: the connection, its turns, a pending request for permission, the turn's events, the mandate being enforced | page: `src/features/acp-session/` (5,744 lines); app folders `acp/session/` (with `permission_verdict.rs`), `llm/` without `embed/`, `vault_agent_tools/` | service crate `turn-engine` with two runners (B0), merged with the in-flight spec's slice 5 |
| **Standing work** | bots and built-in rounds, their triggers, what is due, claims, ceilings, runs | page: `src/views/library/lib/rounds/`, `src/features/library-rounds/`, `src/entities/library-round/` | service crate `standing-work` (B1); the bot file's schema in `vault-document` (B2) |
| **Agent setup** | which agent programs are installed and where, sign-in state, protocol adapters, attached tool servers, model connections, the optional judgment service | app folders `acp/` outside `session/` (detection, install, registry, isolation), `connectors/`, `agent_setup.rs`, `jev.rs` | stays; typed in place when the Agents screen next changes |
| **Harness** | the repository's instruction files and the settings scopes, read-only | app folders `harness_source/`, `harness_scopes/` (exceptions two and four) | stays |
| **Consent and settings** | folder grants and the stable ids they carry; allowances and their counters; switches Rust must know before a page exists; secrets | grants in `vault/grants.rs`, checked through `vault/scope.rs`; allowances in the page's `localStorage`; Workshop switches mirrored from the page; `secrets.rs` | one home, `src-tauri/src/consent/` (created by the first terminal slice for one switch; allowances move in with B1) |
| **Record** | what Atlas sent, wrote and refused; the agent undo store | crate `agent-undo`; app folders `llm_audit/`, `audit_read/`, `agent_undo.rs`; `mcp-server/src/audit/`; the page's ledger writer | the three files stay (public vault contracts) and gain one shared optional key (B3) |
| **Shell** | the window, tray, menu, update, deep links, the verification harness, command registration | app folders `app_shell/`, `webview_verify/`, `child_process/`; `update_offer.rs`, `lib.rs`, `coded_error.rs`, `blocking.rs` | stays |

**Repository and Connected source are different facts about what can be the same folder.** A
connected source is a binding from a project node to a code folder, with a read grant; it answers
"what does this code say". A repository is a Git checkout; it answers "what is changing here". When
the code folder is a checkout they share one `RepositoryId` (3.6), which is how Workshop's choice
and the Changes screen's choice become one fact (problem 3.9) without either domain depending on the
other. That arrives with C1; in the first version each screen still keeps its own remembered choice
and one press copies it across (6.5).

Every route has a row. Screens are layouts over domains; no screen owns a rule.

| Screen (route) | Reads from | Asks to change |
|---|---|---|
| First run and home (`/`) | Vault, Consent, Connected source | Consent (pick a folder), Vault |
| Map (`/topology`) | Vault, Conversations, Record | Vault, Conversations |
| Ontology (`/ontology`, `/edit`, `/insights`, `/studio`) | Vault | Vault |
| Projects (`/projects`, `/project/new`, `/project/fallback`) | Vault, Connected source | Vault, Connected source, Consent (source grant) |
| Library | Library, Vault, Standing work (drafts) | Library, Vault |
| Planning | Library, Vault | Library |
| Docs (`/docs`) | Vault (bundled documentation vault) | none |
| Automations | Standing work, Conversations (a run's turn), Record | Standing work, Consent |
| Changes | Repository, Vault, Connected source (meaning) | none |
| Git | Repository (the vault's own checkout) | Repository |
| Workshop (`/work-status`) | Hosted sessions, Repository, Machine | Hosted sessions, Repository (worktrees, later) |
| Harness (`/architecture`) | Harness, Agent setup | none today |
| Agents, tool server (`/agents`, `/mcp`) | Agent setup, Consent | Agent setup, Consent |
| Settings (menu) | Consent and settings | Consent and settings |
| Not found (`/$`) | none | none |

### 3.3 The picture

```
 PAGE (TypeScript)                                            one bundle, generated types
 ┌──────────────────────────────────────────────────────────────────────────────────────────┐
 │ views ─ widgets ─ features (one act each) ─ entities (one domain noun each)              │
 │                     core-link:  call · open · one signal fan-out · fact-sheet store      │
 │                                 collection store · screen requests                       │
 └─────────────────────────────┬────────────────────────────────────────────────────────────┘
      PAGE DOOR: typed commands│ and streams, one table of names
 APP PROCESS (Rust)            ▼
 ┌──────────────────────────────────────────────────────────────────────────────────────────┐
 │ Shell: command registration · table of names · signal fan-out · lease                    │
 │ Compositions:  Workshop board · Remove a worktree · Needs you · Long work                │
 │                                                                                          │
 │  standing-work ──TurnRunner──► turn-engine ──AgentLauncher──► agent program (stdio)      │
 │       │   └──Drafts──► Library            └──ToolServerLauncher──► tool server (child)   │
 │       └─Allowances─► Consent ◄──Grants────────────┐                                      │
 │  hosted-sessions ──KeeperLink──► terminal holder ► session-terminals ──PTY──► agent      │
 │       └─Grants, ProgramLookup─► Consent, Agent setup        ▲ notice socket: one word    │
 │  repository-state    Machine (leased)    Harness            └── notice-helper ◄── hooks  │
 │  Vault ◄── Library ◄── Connected source          Record ◄── all                          │
 └───────────────────────────────────────────────────────────┬──────────────────────────────┘
                                                             │ files
        TOOL SERVER DOOR (stdio)                    ┌────────▼────────────────┐
  an outside agent ──► ontology-atlas-mcp ─────────►│ the vault folder        │
                        no link to the app          │ notes · .ontology-atlas │
                                                    └─────────────────────────┘
 Next step (7.9): the terminal holder moves into a separate terminal-keeper; KeeperLink becomes a
 socket with proof by a keychain secret. Nothing above the port changes.
```

A named arrow is a port: the crate at the tail declares the trait and the app crate hands it the
implementation.

### 3.4 How domains may meet

In this order of preference. The first that fits is the one to use.

1. **Through a fact.** One domain changes something it owns; another domain's fact sheet is built
   from that topic and refetches. No code connects them.
   - A hosted agent commits. The repository watcher moves `Repository`. The Changes screen's sheet
     is built from `Repository` and redraws. Workshop and Changes share no code.
   - A run writes a draft page. `Vault` moves. Library shows the draft; Automations shows the run
     because `Runs` moved.
2. **Through a composition.** When one answer needs two domains, or one act must happen in two
   domains in order, a named module in the app crate does it and is tested with no window.
   - *Workshop board* reads worktrees (Repository), hosted sessions, and outside sessions and load
     (Machine), and draws each agent once.
   - *Remove a worktree* (later; it is the ninth written exception, already specified): refuse while
     a hosted session in it is alive or its end is unproven; then ask Repository to remove. Each
     step's failure is a named result. No automatic undo of a finished step.
   - *Needs you* lists everything that waits for the person's yes or no across domains (3.7). The
     name is Atlas's own (the Work status spec's title).
   - *Long work* lists what is running now (a mapping, a meaning job, a run, a turn), replacing the
     hand-wired adapter in the shell. It is built with B1, the slice that removes that adapter.
3. **Through a port.** `Grants` (an id to a granted folder; in the first version, a granted
   repository path and a worktree's id in Git to the folder Git lists), `ProgramLookup` (a fixed
   tool name to an absolute path), `KeeperLink` (start, write to and end a terminal),
   `AgentLauncher` and `ToolServerLauncher` (start a conversation's programs), `SecretStore`,
   `Clock`, `TurnRunner` (Standing work asks Conversations for a turn under a mandate), `Drafts`
   (Standing work asks Library to judge and place a page).

Never: a service crate that depends on another service crate; a view that imports a view; a shell
module that imports a feature to relay for it.

Compositions live in `src-tauri/src/compositions/`, in files that do not name `tauri`. They become a
crate the day a second program needs them, not before.

### 3.5 Adding things: four closed lists

Goal 3's criterion 8 needs the lists written. Each is checked against its first real addition.

| Adding | Touches exactly |
|---|---|
| **A domain** | one service crate (and rule crates if it has pure rules) in the lint family; its topics in `atlas-contract`; its entries in the table of names; thin commands in `src-tauri/src/commands/<domain>.rs`; ports wired in the app's composition root; one page entity; its kind and domain in each manifest, which generate its row in the register (3.1); its exception section and marker if it reaches outside the vault. And, where it applies: a roster row in `.claude/rules/surfaces.md`; one field on another domain's reply when its rows must be marked there; `tauri.conf.json` and the packaging scripts when it bundles a program; `Info.plist` when it can cause a system prompt; the quit path and the update offer when it holds something a restart ends. Hosted sessions are the first addition and wrote this list; the second addition checks it |
| **A screen** | one route file; one view folder (layout and address only); widgets; a row in 3.2's screen table; a destination in the screen-request union if others may ask it to show something; `docs/ARCHITECTURE.md`'s route list and a `docs/features/` file (existing rule) |
| **An agent tool for hosted sessions** | one adapter module in `hosted-sessions` (arguments, hook entries, word table); its copy; its exception text; scripts for the stand-in agent. Nothing in `session-terminals`, `session-progress`, the keeper or the page's widgets |
| **A kind of standing job** | its definition's schema in `vault-document`; one mandate builder in `standing-work`; its brief text; a row on Automations. Nothing in `turn-engine`, the clock, the ledger or Consent |

### 3.6 Ids

Problem 3.15 asked what an id is. An id is an opaque string to the page (a branded generated type);
the page never builds one and never takes one apart.

| Id | Who makes it | Survives a restart | How the page first learns it |
|---|---|---|---|
| `VaultId` | Consent, when a folder is first granted; stored beside the grant | yes | from the picker's reply or the list of granted folders |
| `OpenId` | Vault, each time a window opens a folder (today's counter) | no, and it never appears in the address | in the open folder's messages |
| `RepositoryId` | Consent, when a checkout is first granted or connected; stored beside the grant, keyed by the checkout's canonical root | yes | from the picker's reply, a connected source, or the list of granted repositories |
| `WorktreeId` | Repository, derived from the `RepositoryId` and the worktree's name in Git | yes, while the worktree exists | in the worktree list |
| `SessionId` | Hosted sessions, at start | first version: no (sessions end with the app). With the keeper: yes, while the session lives | in the session list |
| `ConversationId` | Conversations, per conversation | no | in the conversation's stream |
| `RunId` | Standing work; written into the ledger | yes | in a job's fact sheet |
| `JobId` | derived: the `VaultId` and the bot file's path in the vault | yes | in the standing-work sheet |

**Not in the first version.** `RepositoryId` and `WorktreeId` arrive with C1 (section 14). Until
then a hosted session names its repository by the path Workshop's commands already send, proved
against the grants every time, and its worktree by the id Git gives it (7.3).

Two rules. **An id that can appear in the address either survives a restart or its screen draws
"this no longer exists" as a state**, never an error. **A path enters Rust only from a native
picker**, and the picker's command answers with an id; that is the target the count below moves
toward. The 149 path parameters of today (89 of them the vault's root) fall family by family as each
is typed; the vault's root is the last, because the in-flight spec owns that surface.

### 3.7 Status: what a session, a turn and a job tell the person

Three questions answered separately, plus where the answer came from. It is part of the domain map
because "something waits for the person" is owned by three domains and joined once.

```rust
pub struct HostedSessionStatus {
    pub life: Life,           // Starting | Alive | Ended | Failed | Lost     from the process itself; Lost: 7.7
    pub doing: Doing,         // Working | Quiet | Unknown                   from words
    pub waiting: Waiting,
    pub helpers: u8,          // helpers (subagents) Atlas saw start and has not seen finish
    pub turns: u32,           // turns begun since the last session start; 0 means the first prompt has not come
    pub evidence: Evidence,   // Words | Notices | Terminal | None           the strongest source now speaking
    pub activity: u32,        // rises with every accepted word; the page animates on the difference
    pub headline: Headline,   // closed; computed in `session-progress` from the fields above
}
pub struct Waiting {
    pub open: WaitReasons,          // every reason now open (a small bit set of WaitReason)
    pub from_notice: WaitReasons,   // those of `open` that only a notice raised
    pub touched: WaitReasons,       // dialog reasons that were open when a key was pressed and are still open
    pub key_unheard: bool,        // a key that could have changed something was pressed, and no word has come since
}
pub enum WaitReason {             // closed; lives in the app, crosses the keeper as a number
    Approval, Question, PlanDecision, ToolForm,       // dialogs: something is open in the terminal
    AwaitsPrompt, ReplyFailed, LimitEnded, SignIn,      // turn reasons: the agent has stopped
}
```

The fold also remembers two things that no row shows: whether a turn is open (a turn began and its
reply has not finished), and whether a reply finished while helpers were still alive.

The type is final from the first slice that shows a row: in step 1, before any word can arrive, a
row simply never leaves "no word yet".

- **A set and flags, not one value.** Two things can be true at once: a named reason is open and
  Atlas does not know what a key just did. One enum cannot hold that.
- **The folder-trust dialog is not a reason; it is silence.** It comes before every hook (MEASURED
  E17), so Atlas hears nothing. It is covered by the headline for "no word yet".
- **A session that has just started is waiting for the person.** The first version passes no first
  prompt, so every agent, once its folder is trusted, sits at its prompt. The session-start word
  therefore raises `AwaitsPrompt`, and with `turns` at zero the row says "Ready. Waiting for your
  first prompt" (forty rows saying "Running" while forty agents wait would be the opposite of what a
  row is for).
- **A reply that finished proves nothing about helpers.** In the paid turn the main agent's
  reply-finished word arrived while a helper was still running with an approval open inside it
  (MEASURED E18). So a dialog reason raised by a word is not released by a finished reply or a new
  turn unless a key has touched it (below). And a reply that finishes while a helper is alive or a
  dialog reason is open is remembered: its "quiet" and its `AwaitsPrompt` are applied when the last
  helper has finished and the last dialog reason is gone, and a helper whose start arrives just
  after an applied reply takes it back. So those words give the same row in either order.
- **What a key does.** The keys that matter are Enter, a digit, a lone Escape and Ctrl+C (7.5).
  1. *Escape or Ctrl+C while a dialog reason is open* dismisses: **every open dialog reason is
     removed**, and `key_unheard` is set. After a dismissal the tool sends no closing word and no
     reply-finished (its reference; MEASURED E15 for a denial), so keeping the reason would say
     "Needs you" with nothing waiting.
  2. *Enter or a digit while a dialog reason is open* answers. `Approval` is removed, for the same
     reason. A reason that has its own closing word (`Question`, `PlanDecision`, `ToolForm`) **stays
     open and is marked touched**, because a question with several parts, or one answered in free
     text, takes more than one key. `key_unheard` is set.
  3. *Escape or Ctrl+C while the agent is working and no dialog reason is open* sets `key_unheard`:
     the person may have interrupted. Other keys change nothing; the person may be typing ahead.
  4. The next word clears `key_unheard`.
- **What releases a dialog reason.** Its own closing word; Escape or Ctrl+C in that terminal; the
  tool's automatic denial, which cancels its request in either order; a session start; the process
  ending. **If it was touched by a key**, also the next word that shows the agent moved on: a tool
  finishing, a reply finishing, a turn beginning, another request. Untouched, none of those releases
  it.
- **"Working" needs someone working.** A tool finishing or a dialog closing sets `Working` only
  while a turn is open or a helper is alive. Without that rule a closing word that arrives a few
  milliseconds after the reply's finish would leave the row on "Working" with nobody working (PRIOR
  a reviewer's probe).
- **A notice is weaker than a word.** The "a permission prompt has waited" notice came about six
  seconds after the request, for an approval and for a question alike, and names neither the tool
  nor the agent (MEASURED E18). It raises `Approval`, marked as from a notice, only when no dialog
  reason is open; and a dialog reason raised by a word releases whatever only a notice raised, so
  the pair gives one reason in either order. Its one use is a prompt that sends no request event (a
  sandboxed command asking for the network, by the tool's reference).
- **A helper is counted only if Atlas saw it start.** A "helper finished" for a helper that never
  started arrived about a second after each finished reply (MEASURED E18, twice); the hook entry
  filters it (7.6) and the count never goes below zero. **A helper whose finish word never comes**
  (an interrupt, a lost word) would otherwise hold every later reply on "Working". The way back is
  the idle notice. The tool sends it about sixty seconds after a reply when nothing was typed since,
  only when no background helper is running, and in a terminal only when the person seems to be away
  from it (read in the tool's hooks reference). So when it comes, zero is the truth: it sets the
  count to zero and applies a remembered reply. It is a slow and conditional way back, and it has
  not been seen in a turn yet (E18 waited 50 s). The walk checks the case that would make it matter
  often: whether an interrupted helper's finish word comes. If it does not, the count needs a faster
  way back before the beta, and that is a decision. A session start resets the count in any case.

**From status to the one headline a row shows.** `session-progress` computes a closed `Headline`;
the page only translates it. First match wins.

| # | When | Headline (English) |
|---|---|---|
| 1 | `life` is `Ended` / `Failed` / `Lost` | "Ended" / "Stopped with an error" / "Ended when Atlas stopped" |
| 2 | no word has arrived yet | "Look at its terminal. No word yet" (detail: it may be asking to trust this folder, or its hooks are off) |
| 3 | `open` holds a blocking reason, in this order: `SignIn`, `ReplyFailed`, `LimitEnded`, `Question`, `PlanDecision`, `ToolForm`, `Approval` | "Waiting for your answer" and so on; with more than one reason open, how many |
| 4 | `key_unheard` | "Key pressed. No word since" |
| 5 | `doing` is `Working` | "Working" (detail: with N helpers) |
| 6 | `open` holds only `AwaitsPrompt` | with `turns` at zero: "Ready. Waiting for your first prompt"; otherwise "Replied. Waiting for your next prompt" |
| 7 | otherwise | "Running" |

That is seven rows and seventeen strings a locale (three for row 1, one for row 2, seven reasons and a
count form for row 3, one each for rows 4, 5 and 7, two for row 6). A headline's message takes no parameter other than a count, which is
what makes "no path, process id or protocol word in a headline" a mechanical check.

**Order.** Hook words are sent without waiting, so two fired a few milliseconds apart can arrive
either way round. The rules above are written so the row after both is the same. The test that holds
it: in every script, every adjacent pair of words is swapped and the headline after the pair
compared; the pairs allowed to differ are a committed list, each with the reason it cannot happen
milliseconds apart. Run as a small program over fifteen scripts (the paid turn's order, the cases
the reviews raised, and one script per kind of word), the rules leave three kinds of pair (MEASURED
E25), and the list starts with them:

| Pair | Why it is allowed |
|---|---|
| a session start and a turn beginning | the first version passes no first prompt, and a person types the next one. Passing a first prompt (7.10) has to remove this entry first |
| a request and its own closing word | the closing word is caused by a person answering the request |
| the permission notice and a closing word | the notice comes about six seconds after a request and every key puts it off. If it does come after the answer, the row says "Waiting for your approval" from a notice until the next finished reply; the walk looks for it |

The slice that builds the fold owns the list; a new kind of pair is a decision.

**The bound on "cannot tell", and the trades it accepts** (problem definition, goal 1, criteria 3 to
5). Checked on every script of the stand-in agent, where the script knows the truth at every step,
and on the trace of the paid turn (E18, written out by hand as words):

- a row never says "Needs you" when the script says nothing waits, except from a permission notice
  that arrives after its dialog was answered (the third kind of pair above; the walk looks for it);
- headline 4 never survives the next word;
- the headline equals the script's truth at every step, except for the differences in one committed
  list of allowed differences. It has three entries, all taken as decisions here (the owner left
  them to the lead):
  1. **Two approvals open at once and one key.** Atlas cannot know which was answered, so the row
     says "Key pressed. No word since" and then "Working" while one still
     waits, until that dialog's notice or the next request.
  2. **A dialog with several parts, half answered, while another word arrives** (a helper's tool
     finishes). The touched reason is released, and the row leaves "Needs you" while the dialog
     still waits.
  3. **A helper whose finish word never came.** After the next finished reply the row says "Working"
     with nobody working, until the idle notice sets the count to zero. That notice comes about
     sixty seconds after a reply with nothing typed, and only when the person seems away from the
     terminal, so a person who keeps prompting sees "Working" after each reply until then. A fourth
     entry needs a decision.

**A trade written down.** Inside a helper every event carries the helper's id and type (MEASURED
E18). The notice helper reads nothing, which is a tested privacy property, and it is why the list
above has its entries. Reading that one field and sending a hash of it would make the set exact per
agent. It is not done in the first version: the property is worth more than the precision. It is one
more column in the word table if the owner later wants it.

The same idea in the other two domains: a conversation waits with `Permission` (a card is open); a
standing job waits with `Allowance`, `DraftReview` or `RunQuestion`. The composition *Needs you* is
their union with the session reasons, keyed by domain and id. It is built when its second source
exists (B3).

### 3.8 Conversations: the missing owner, and one engine

Today the protocol client, the conversation's state, most of the permission rules and the tool
server's start are page code; the page can send any protocol line, and Rust then places connector
secrets into it (problem 2.4 to 2.6). Separately, the in-flight spec's slice 5 plans a Rust loop for
the API-key agent in `src-tauri/src/llm/agent_turn/`. Two engines would mean two judges.

**One engine** (section 14): the service crate `turn-engine`, with two runners behind one trait.

- **The engine owns the turn.** It holds the conversation's state and answers every request for
  permission from the mandate. The page opens a stream of the conversation's events (the present
  first) and sends acts: a prompt, a stop, an answer to a card. A page reload in the middle of a
  card finds the card still open.
- **Two runners.** The protocol runner speaks the agent protocol to a program started through the
  `AgentLauncher` port. The API-key runner is the in-flight spec's slice 5, written against the
  engine instead of beside it; its criterion (Rust counts the audit line's scope from the body it
  composed) is kept as written. That spec gets a Revisions entry.
- **It starts from what is already in Rust**: `acp/session/permission_verdict.rs` (181 lines and 318
  of tests) becomes the judge's core, and the cleared-environment start of the tool server
  (`vault_agent_tools.rs:189-192`) becomes the `ToolServerLauncher`.
- **The mandate is built in Rust and never by the page.**

  ```rust
  pub struct Mandate {
      pub started_by: StartedBy,          // Person | Clock | CatchUp      stamped by Atlas, never by the agent
      pub on_behalf_of: Option<JobId>,
      pub tool_server: ToolServerMode,    // which vault, read-only or not, which profile, asks before a write or not
      pub connectors: Vec<ConnectorId>,   // only ones allowed on this computer
      pub answers: Answers,               // per kind of request: Allow | Refuse | AskThePerson
      pub ceilings: Ceilings,
  }
  ```

- **Narrowing and boundary are two things.** Starting the tool server read-only narrows what the
  agent is offered; the engine's refusal of a request outside the mandate is the boundary. Both are
  built, each is recorded, and the words never mix them.
- **A yes is for what was shown.** An answer names the request it answers and a hash of what was
  shown; if either differs, nothing runs and the card is shown again. This is the repository's own
  rule for writes (`expected_mtime`, decision 2026-08-17 (26)).
- **A card holds the turn** (problem 2.11). While a card is open the engine sends the agent nothing
  and accepts no second request from it, so the agent cannot reword around the card and the person
  never chases a moving request. A lasting yes, when the person chooses one, is scoped to one act on
  one target (this tool on this folder, this address), never to every act of a tool. Users of other
  bot tools report that approvals tied to changing wording push them to "always allow" (REPORTED);
  the hold is the answer, not a looser match.
- **Never choose a lasting allow for the person** (kept: decision 2026-11-16's falsifier).
- **Secrets are placed by the engine into lines the engine composed.** `acp_send(line)` and the
  substitution of secrets into a page-composed line are deleted.
- No new dependency is proposed: a hand-written line protocol over `serde_json`, as the page has
  today. An official protocol crate exists and was not evaluated; if the slice chooses it, it gets
  the license check of section 15 then.

### 3.9 Where an optional Layer 2 would sit

Nothing is built for it, as the rules require. The structure does not block it, promise by promise
(`forbidden.md`):

1. *Layer 1 stays free, complete and offline.* A Layer 2 service would be one more service crate. No
   foundation, rule or service crate of Layer 1 may depend on it (a `cargo metadata` check, added
   with it), so removing it leaves everything working.
2. *Nothing is collected silently.* A signal carries no content (principle 4), so nothing can be
   read off the fan-out. Sending off the machine is a port handed only to that crate, and its entry
   names the local log that records each transfer (`SENDS`, 5.2).
3. *Login is never forced.* No command of Layer 1 takes a signed-in identity; Consent holds grants
   and allowances per computer, not per account.
4. *Data remains portable Markdown.* Facts live in vault files with a format number; app data holds
   only what can be rebuilt, plus consent.
5. *Promises are not reversed.* Allowances and secrets never travel; a vault file from a newer Atlas
   is shown as that and never rewritten (5.10).
6. *Safe means open to audit.* Every command, with the written exception it acts under if it has
   one, is in a generated table; every door is in one table with its test.

---

## 4. Process model

### 4.1 Who lives where

| Process | Holds | Ends when |
|---|---|---|
| Page | drawing, input, routing, copy, view state | reload, navigation, app quit |
| App process | command registration, every domain's rules and facts, conversations, standing work and its clock, the open folder, leased watchers; **in the first version also every hosted terminal** (PTYs, screen models, the notice socket) | app quit, update, crash |
| Children of the app | agent programs of conversations and runs; a tool server per conversation; the embedding worker; **in the first version the hosted agent programs** | with the app |
| `notice-helper` | nothing; sends one token and one word | at once |
| `ontology-atlas-mcp` | nothing between calls; reads and writes the vault. No link to the app process; they share only the folder | its client closes it |
| Terminal keeper (the next step) | PTYs, screen models, each session's fold, both sockets | no session and no app for a stated idle time; "End all agents" |
| A command-line program | **none.** The CLI was deleted on 2026-11-29 (VERIFIED decision `ef19b0eb`); if one returns it is a new door built on the tool server | |

### 4.2 What survives what

| | Page reload | App quit | App update | App crash |
|---|---|---|---|---|
| Where the person is looking (the address) | yes | restored | restored | restored |
| The open folder's graph | sent again | read again | read again | read again |
| A hosted session, first version | **yes** (it lives in the app process) | **no; Atlas's own Quit asks first** | **no; the update offer names how many will end** | no; at the next start its row says "Ended when Atlas stopped" (7.7) |
| A hosted session, with the keeper | yes | yes | yes | yes |
| A conversation and its turn | yes after B0 (today: lost) | no | no | no |
| A run of a standing job | yes after B1 (today: lost) | cut and recorded as cut; caught up once at next open | same | same |
| A note, a draft, a ledger line, an allowance, a setting | yes | yes | yes | yes |

Two decisions already taken are kept: conversations end with the app, and standing work runs only
while the app is open (VERIFIED decision `0e82da66`). **The keeper is not a scheduler and must not
become one**: its dependency closure may not contain `standing-work` or `turn-engine` (a check,
added with the keeper). If the owner later wants runs with the window closed, the path is the app
process staying alive without a window, by a new decision; no process is added.

### 4.3 What a program of the person can do, stated once

Atlas starts unsandboxed programs on purpose. The threat model for every part:

- Any program running as the person, a hosted agent included, can read and write every file the
  person can: the vault, and everything under Atlas's app data. It can read another process's
  arguments and environment, signal the person's processes, and write text onto another terminal's
  device (PRIOR E14).
- It cannot read a keychain item another signed app created without a prompt the person sees (PRIOR
  E8), and it cannot inject keystrokes into another terminal (PRIOR E14).

Consequences that hold everywhere:

1. **A file under app data is never trusted to say that the person consented.** Allowances and their
   counters carry a keyed hash under a key held in the keychain (8.1). With the keeper, the app
   socket's secret is in the keychain too.
2. **A hosted agent can do what the person's own terminal lets it do, and one thing more: folders
   the person allowed Atlas open for it without asking**, because macOS charges its file access to
   Atlas (7.8). It is handed a token that can move its own row's light and nothing else.
3. **A state light can be falsified by a program of the same person** (the token is in its
   environment). That is accepted and written in the exception; nothing can be driven with it.
4. **The vault is the person's.** Another program editing a note is not something Atlas prevents;
   Git is the record. What Atlas guards is what it adds beyond a terminal: unattended runs,
   connector secrets, approvals.
5. Development builds are outside these promises where the keychain is involved: an ad-hoc signed
   build is refused its own keychain item after a rebuild (PRIOR E8). They say so.
6. **The page can type into any hosted session**, so a script running in the page would be the
   person's keyboard. The guards: the content policy that allows no script but the bundle's own,
   terminal cells drawn as text and never as markup, and no link opened from terminal output without
   a press.

---

## 5. The contract layer

### 5.1 It grows out of what is merged

The open folder has a typed surface, merged on 2026-11-30: two request-and-reply commands
(`open_vault_snapshot`, `open_vault_search`), 12 generated types, a "newest request of a kind wins"
record, coded errors, one generated TypeScript file with a test that fails on drift, and one
staleness function. Its stream of changes, its layout and document commands are specified and not
merged. This design **builds on it and adds no second of anything**.

| Question | Answer | What happens to merged work |
|---|---|---|
| One table of names, or one per domain? | **One**, a static list in the app crate. The open folder's two commands are its first entries. What that spec calls its "request registry" (`open_vault/requests.rs`) is not a table of names: it is the rule "newest wins", one of three calling rules (5.4) | `requests.rs` stays and is that rule's implementation |
| One revision idea, or two? | **One.** A revision is the number of the state of one owned thing. The open folder's `(open_id, revision)` is the topic `Vault { open }` with its revision. A request number is not a revision | The shared `Revision` newtype is used by new domains from the first slice. The open folder's field takes it in C3, as a declared one-line change of the generated file (the wire does not change; PRIOR a reviewer's probe). Not before |
| Who owns a topic's revision? | **The domain that owns the fact** (5.5) | the open folder already numbers its own |
| Where does generated TypeScript live? | **`src/shared/contract/`** | `src/shared/lib/open-vault/open-vault-protocol.ts` moves there as a pure rename, in one commit handed to the in-flight integration's lead, because that folder is theirs |
| One staleness rule? | **One**: `replyIsCurrent`. A fact sheet uses the same comparison without the request number | it moves into `core-link` with the page link and serves both |
| Which comes first, the contract seed or the open folder's stream? | **The seed** (slice C0), so the in-flight spec's slice 3 builds `open_vault_start` as a stream entry in the one table and is the seed's second user before its shapes harden | that slice's lead reviews the seed's design note |

### 5.2 The shared crate

`atlas-contract`: foundation, depends on `serde`. Its types derive the TypeScript trait behind an
optional `bindings` feature that only the app crate's `[dev-dependencies]` switches on. The merged
pattern (`#[cfg_attr(test, derive(TS))]`) cannot work across crates, because a dependency is never
compiled with `cfg(test)` (PRIOR a reviewer's probe, run twice: `E0277`; with the feature it passes
and the shipped app links no `ts-rs`).

```rust
pub struct Revision(pub u32);
pub trait IdOnly {}                         // implemented by id newtypes and closed enums, nothing else
topics! {                                   // the macro asserts every field is IdOnly; a String field does not compile
    HostedSessions {},                      // one list for the app: at most the session limit, 40 rows
    QuitQuestion {},
    // later, each added by its first user: Vault { open }, Repository { repository }, Conversations,
    // StandingWork, Runs, Consent, AgentSetup, Machine
}
pub struct Signal { pub topic: Topic, pub revision: Revision }
pub enum SignalFrame { Present(Vec<Signal>), Changed(Vec<Signal>) }
pub trait Publisher: Send + Sync { fn changed(&self, topic: Topic, revision: Revision); }
pub trait Sink<T>: Send { fn send(&self, item: T) -> Result<(), Closed>; }

pub trait FailureCode: Copy + 'static { const ALL: &'static [Self]; fn code(self) -> &'static str; }
pub struct Failed<F: FailureCode> { pub code: F, pub detail: Option<String> }

pub trait Command {
    const NAME: &'static str;                          // "session_begin": the Tauri command's own name
    const CALLS: Calls;                                // Independent | NewestWins | InOrder
    const EXCEPTION: Option<&'static str> = None;      // the written exception it acts under: "hosted-agent-terminal"
    const SENDS: Option<AuditedBy> = None;             // set when it sends off the machine: the local log that records it
    type Input; type Output; type Failure: FailureCode;
}
pub trait FactSheet: Command { const BUILT_FROM: &'static [TopicKind]; }
pub trait Stream { const NAME: &'static str; const CARRIES: Carries; const EXCEPTION: Option<&'static str> = None;
                   type Open; type Item; type Failure: FailureCode; }
pub struct Built(pub Vec<(Topic, Revision)>);          // every fact sheet's reply carries it
```

The marker trait alone does not stop a hand-written variant with a text field (PRIOR a reviewer's
probe); the `topics!` macro is what does, so topics are declared only through it.

`HostedSessions` has no key in the first version. The whole list is at most forty rows and 13 KiB
(MEASURED E21), and step 1 mints no repository id (7.3). A row names its repository, so the page
filters; when C1 brings repository ids a row gains that field, which adds and changes nothing.

### 5.3 Commands stay Tauri commands

Putting every command behind two generic entries was weighed and cut. It has a cost (end-to-end
fakes break, handlers that take the window are rewritten, raw bodies need a second form) and solves
no measured problem. Section 5.11 gives the whole argument as the answer to "should Atlas use RPC?".

- A command is an ordinary `#[tauri::command]` in the shell (`src-tauri/src/commands/<domain>.rs`
  for new domains; where it is today for existing ones). **One small macro builds the handler from
  its entry**, so the handler's name and its types cannot come from two places:

  ```rust
  command!(session_begin: SessionBegin, |sessions: State<'_, HostedSessions>, input| sessions.start(input));
  // expands to a #[tauri::command(async)] fn session_begin whose input, output and failure types are
  // SessionBegin's own, and to a compile-time comparison of "session_begin" with SessionBegin::NAME
  ```

  Without the macro a handler named `session_begin` could be typed from another entry and still
  compile and pass its test; with the name comparison the mismatch is refused at compile time (PRIOR
  a reviewer's probe: error `E0080`). The macro compiles against `tauri` 2.11.6 and registers in
  `generate_handler!` (PRIOR a reviewer's probe). The design note P1 keeps that proof and fixes the
  shape the page sends: the handler's one parameter is named `input`, so every typed call sends `{
  input: … }`, and the generated table says so.
- The body is one call into the domain crate, which is where tests drive it, with no window.
- A stream is a command that takes a channel; the domain sees a `Sink`.
- A command with a raw body or a raw reply (14 sites today, the open folder's snapshot among them)
  stays as it is and is an entry whose input is marked raw.
- `core/` in the app crate holds the table of names and the fan-out and names no `tauri`.
- **The gate**: every name in `generate_handler!` is an entry in the table or a line in a committed
  legacy list, and the list only shrinks. It starts at 174 (176 less the open folder's two). The
  count of registered commands is not a gate: the in-flight spec and five specified exceptions will
  add commands, as entries.

**Typed where it is** is the default for the 176: a family's argument and reply types gain the
derive, each command gains an entry (calling rule, its closed list of codes, its exception if it has
one), and the bridge file's hand-declared types are deleted. The handler does not move. A family
moves into a crate only when it is rewritten for its own reasons (Repository, Conversations,
Standing work).

### 5.4 Failure, and three ways to call

**Failure builds on today's convention** (`coded_error.rs`: "`<code>` or `<code>: <detail>`", parsed
by `native-error.ts`). `Failed<F>` goes over the wire in exactly that form. What is new is only that
`F` is a closed enum per command, generated into the table, so the page gets `{ code, detail? }`
with `code` typed. The detail stays: it is machine fact (an OS error, a line of stderr), never
localized, never matched, and it is what person A opens under the summary. The count that falls is
sites that pass raw error text without a code.

| `Calls` | Rule | Where it is done | First user |
|---|---|---|---|
| `Independent` | calls do not affect each other | nowhere | most commands |
| `NewestWins` | a newer call of the same kind makes older ones answer `cancelled`; an older reply is dropped | Rust (`requests.rs`) and the page's staleness rule | the open folder's search (merged) |
| `InOrder` | the page sends the next call for a key when the previous one resolved, and joins what queued meanwhile into one call where the entry declares a join | the page's `call()`, as one promise chain per key; no sequence numbers and no gap rule in Rust | the open folder's snapshot (merged, `tauri-open-vault.ts:11-22`); `terminal_keys`, whose join is concatenation |

### 5.5 Signals, and who numbers them

- **Ids and a number only**, by the macro of 5.2. One signal is 66 bytes as JSON (MEASURED E21).
- **The owner numbers.** A domain keeps a counter per topic beside the state it guards, raises it in
  the same critical section as the change, and calls `publisher.changed`. Its fact sheets read the
  counter in that same section, so "built from revision N" is exact. Counters live in the app
  process and only rise while it lives. With the keeper, the owner on the app's side is the mirror
  in `hosted-sessions`, which raises its own counter whenever the mirror changes, including when the
  keeper is lost; a keeper restart never makes numbers run backwards.
- **A signal is published only when what a screen draws changed.** For hosted sessions that means
  the headline, the helper count or the life of a row; a word that changes none of them raises
  `activity` inside the holder and publishes nothing. On the order of words of the paid turn, 10 of
  14 words publish (MEASURED E25).
- **No spacing in the fan-out.** Joining signals inside a time interval was weighed and cut: the
  page's store already turns every signal that arrives during a fetch into exactly one more fetch
  (6.3), and forty busy sessions make 3 to 32 words a second, each folded in 16 ns (MEASURED E21).
  Spacing is built the day a count test fails, not before.
- **The present, then changes.** Opening the stream answers with every live topic and its number. No
  log.
- **Today's five event names.** `vault-changed` and `vault-index-updated` and the vectors status are
  change notices and become topics as their domain joins (C3). Install progress and the file-drop
  offer are content for one surface and stay streams or events of their own.

### 5.6 Five roads for data

| Road | Shape | Bounded by | Examples |
|---|---|---|---|
| **Fact sheet** | whole, replaced; the reply carries `Built` | a declared ceiling of rows, tested on a fixture at that ceiling | the session list (13 KiB at 40 rows, MEASURED E21); the Workshop board (26 KiB at 50 worktrees and 30 sessions, PRIOR E13); a bot's page; settings |
| **Collection stream** | the present in numbered parts, then changes, under one identity and revision | message caps | the open folder's graph (specified in the in-flight spec, not yet merged; it will be the first one, built on this table); a conversation's events |
| **Byte stream** | a snapshot at one position, then raw bytes from that position | bytes the page has not yet acknowledged (`terminal_ack`), then drop and snapshot again | a hosted terminal's output |
| **Paged read** | a bounded page and an opaque cursor for the next | page size | Git history, audit lines, the ledger, a long change list |
| **Document read** | one command, one note | the note | a note's text |

The rule for choosing is size and rate: **anything that grows with the vault or with time is a
stream or a paged read; anything else is a fact sheet with a ceiling.** A fact sheet holds facts and
product rules (a headline, an order), never layout or copy.

### 5.7 Generated TypeScript, the table of names, and typed fakes

- **Types** come from `ts-rs` 12.0.1 (MIT), by a Rust test in the app crate that regenerates and
  fails on any difference, as `bindings_tests.rs` does today. Rules kept: no 64-bit integers in the
  contract, no `skip_serializing_if` (PRIOR E5).
- **The table of names is new generator code.** The same test walks the static list of entries and
  writes `src/shared/contract/names.ts`: for each command its input, output, failure codes, calling
  rule (with key and join) and its exception slug if it has one; for each fact sheet its topics; for
  each stream what it opens with and carries. `call` and `open` in `core-link` are typed wrappers
  over Tauri's `invoke`, typed from that file.
- **Fakes are typed from the same file** (problem 3.14). Browser specs and unit tests answer a
  command through one helper, `fakeCommand(name, reply)`, whose `reply` type is the entry's output.
  The count of test files that name a command outside the helper only falls.
- **Criteria that can fail:** an entry or type changed without regenerating fails the Rust test; a
  normal build's dependency tree holds no `ts-rs`; a file of deliberately wrong calls and a file of
  deliberately wrong fakes (`// @ts-expect-error` on each line) fail `tsc` if any line starts to
  compile.

### 5.8 Doors

Principle 7 says every way in is named. The table is complete for the app as it is and as this
design changes it; each row has a surface and a test that can fail. Three doors exist today without
a test of their own; each row names the slice that writes it, and until then the generated table
marks the door "no test yet". That count is 3 and only falls.

| Door | Who comes through | Surface | The test that can fail |
|---|---|---|---|
| **Page** | the person, through the page | the table of names; ids where they exist, and a path proved again against the grants where they do not yet (3.6); the check is made in the domain through `Grants` | a folder never granted is refused, by id or by path |
| **Tool server** | an outside agent the person configured, or an agent inside a turn | the tools of `surface/tools.json`, narrowed by how the server was started; it refuses writes under the bots folder (8.1) | the existing differential and consent tests; one per start mode |
| **Turn** | the agent inside a conversation or a run | what the mandate offers and how it answers | with no page, a request outside the mandate is refused and recorded |
| **Notice socket** | `notice-helper`, run by a hook of a hosted session | one session token and one word of bounded length and a fixed alphabet | a wrong token moves nothing; random input causes no panic; an unknown word is ignored |
| **App socket** (with the keeper) | the app only | the keeper's messages | the recorded attack is granted nothing (PRIOR E7) |
| **Deep link** | whatever opens an `atlas:` address | exactly one grammar (`app_shell/deep_link.rs`); it may only show or open, like a screen request | a link alone starts, types into, ends or approves nothing |
| **A second launch** | another start of the app with arguments | the running window is shown; arguments are ignored but for the deep-link grammar | no test yet; written by the shell slice of hosted sessions: a second launch's arguments alone start, type into, end or approve nothing |
| **A file dropped from Finder** | the person, or anything that can drop a file | an offer to import; nothing is read until the person confirms | no test yet; written by the first Library slice (B3): no command reads a dropped file before the confirm press. For terminals, the widget's slice adds: a file dropped on a terminal types nothing |
| **Verification harness** | anything that sets the harness switch, which is compiled into the installed app | the `verify` channel: it starts only the stand-in agent, found at one fixed place in the build tree and never by a path from the environment (7.8), and sees no session of another channel | a `verify` app lists and ends nothing of another channel; an installed bundle's `verify` channel can start nothing |
| **Updater** | the update server | a signed manifest; installed on the person's press | no test yet; written by the packaging slice (R1): the configuration names the public key and an unsigned manifest installs nothing |
| **The watched folder** | Git pull, a sync tool, any program of the person | files are data, never an instruction or an approval; a bot file is inert until allowed here; a malformed file is named and skipped | a pulled bot file runs nothing; a planted instruction in a note changes no setting |

What is not a door, by structure:

- **No agent can start, type into, end or approve a hosted session, or make a standing job run, or
  change consent or a setting.** None of those is a tool; `mcp-server` does not link the crates that
  could (a `cargo metadata` check); and for bots the proof is a behaviour test, because a bot is a
  file and any program can write a file (8.1).
- **No route, link or request between screens performs an act** (6.4).

### 5.9 What a command may do: a slug, a lint and a port

A nine-value `Effect` label on every entry was weighed and found to guard nothing. A handler that
declares "reads Atlas state" and starts a program compiles (PRIOR a reviewer's probe), and a label
written 176 times by hand goes stale. **What is kept is the two parts that have a check**:

- `EXCEPTION`: the slug of the written exception a command acts under, when it reaches outside the
  vault, runs a program or signals a process. The check: every slug an entry names has a marker in
  `.claude/rules/surface-exceptions.md` (`<!--exception:hosted-agent-terminal-->`, the way
  `forbidden.md` marks its design rows), and every marker is named by at least one entry. A slug,
  because that file numbers its exceptions only in sentences and holds two in one section; a gate
  may not rest on a position in prose.
- `SENDS`: the name of the local log that records the transfer, for a command that sends anything
  off the machine. The check is the existing audit tests of that log.

**The guard is what the repository already has.** A crate in the lint family cannot name `std::fs`
or `std::process::Command`; the planted-crate test proves each line fails. So:

- every new rule and service crate joins the family;
- the only way such a crate starts a program, opens a terminal or signals a process is a port the
  app crate hands it (`KeeperLink`, `AgentLauncher`, `ToolServerLauncher`);
- `session-terminals` is the one crate that may link the terminal libraries, and only the app crate
  and later the keeper may depend on it (a `cargo metadata` check).

Then what a domain function can do is decided by what it was handed: it can run a program exactly
when it was given the port, and the port's implementation is the one place the exception is named.
The slug check arrives with its first user, `session_begin`.

### 5.10 Versions

| Between | Rule |
|---|---|
| Page and app process | one bundle; no negotiation, no capability list |
| App and `notice-helper` | hook entries hold the helper's absolute path inside the bundle. The notice frame (token, word) never changes. A word the receiver has no row for is ignored. If the bundle moved and the hooks point at nothing, the row falls back to headline 2 or 7 and its detail says "Atlas hears nothing from this session" |
| App and keeper (with the keeper) | one protocol number that only rises; fields are added, never changed; the proof, the greeting and the stop never change. Hand-written frames of every released number are committed, for both sockets, and the candidate must read them all. The word table travels in the start plan, so an old keeper folds a new word correctly |
| App and the tool server it starts | same bundle |
| Outside agents and the tool server | the public contract in `surface/`; a change needs a decision record (existing check). An outside agent can keep an old server process alive across an update; the two meet only in vault files |
| Files in the vault (a bot, the schedule store, the three logs) | a format number from the first day; fields are added; a reader keeps what it does not know. A file from a newer Atlas is shown as that and never run or rewritten |

### 5.11 Should Atlas use RPC? One answer per boundary

"RPC" means: one side names a method, sends typed input, and gets a typed answer or a typed failure.
Atlas has four boundaries where that happens. The short answer: **Atlas already uses RPC at every
one of them; what it should not add is a second layer of it.**

| Boundary | Decision |
|---|---|
| Page and app process | **Keep Tauri commands, typed in place.** No registry or dispatcher in front of them |
| App and terminal keeper (the next step) | **A small wire of Atlas's own**: one closed message list per direction as JSON, terminal bytes as raw frames, every frame locked. No framework |
| Tool server (MCP) and agent protocol (ACP) | **Keep as they are.** They are JSON-RPC by other parties' specifications |
| A second caller, if one ever comes | **Then** a dispatcher is added, generated from the table of names that exists by then. A local change |

#### 1. Page and app process

**What is there.** A Tauri command is request-and-response RPC already: a name, input as JSON that
`serde` checks against a Rust type, an answer or an error, and a list of commands the window is
allowed to call. One call costs 0.135 ms (PRIOR E6). There are 176 registered commands. One program
calls them: the page. The command-line program was deleted on 2026-11-29 (VERIFIED decision
`ef19b0eb`); there is no mobile app and no remote host.

**What a registry would be.** One command, `rpc`, that takes a method name and an input, validates
the input, checks the caller, and calls the method from a table.

**What it would buy, and what already gives the same thing.**

| A registry would give | Atlas gets it from |
|---|---|
| Typed input, output and failure per method | the entry of 5.2 and the generated TypeScript (5.7). Types are generated from Rust by a test in either design, so the risk of stale generated files is the same either way, and so is its guard: the test that fails on any difference |
| One list of every method | the table of names, generated from the entries; the gate "every registered command is an entry or on a legacy list that only shrinks" (5.3) |
| A name that cannot drift from its types | the `command!` macro, at compile time (5.3; PRIOR a reviewer's probe). A registry's string table would check the same thing later, at start-up or in a test |
| Tests without a window | a command's body is one call into a domain crate; tests call that function. On the page, fakes are typed from the same table (5.7) |
| A check of who is calling | there is one caller. What must be checked is not who but what for: an id of a folder that was never granted is refused in the domain, through the `Grants` port, and that holds for any caller |

**What it would cost** (MEASURED on `main` today).

- Of the command definitions, 29 take the app handle, 14 a window, 16 managed state, 1 a channel,
  and 9 a raw request or reply. Behind one dispatcher each of those needs another way to reach what
  Tauri hands it today.
- 50 files under `tests/e2e` install a stand-in for Tauri's call function and answer by command name
  (PRIOR a reviewer's count: 75 specs and 34 unit tests name a command). Behind one `rpc` command
  every one of them changes.
- The allow-list of commands a window may call (`src-tauri/capabilities/`) would shrink to one line
  that allows everything, and the list would have to be rebuilt by hand inside the dispatcher.

**Decision.** Typed in place, family by family, with the legacy list as the count that falls.
Nothing measured is solved by a dispatcher while the page is the only caller.

#### 2. App and terminal keeper (the next step, 7.9)

In the first version there is no wire: `hosted-sessions` talks to the terminal holder through the
`KeeperLink` port with plain Rust values. The wire arrives with the keeper, as the crate
`keeper-protocol`. Its shape:

- **Three kinds of traffic on one socket.** *Requests* from the app carry a number and get one
  answer with that number (start, end, resize, attach, detach, list). *Events* from the keeper carry
  none (a status changed, a session ended). *Bytes* flow both ways as their own frames (terminal
  output with its position in the stream; typed input), and the app acknowledges output by position,
  which is what lets the keeper drop and send a fresh snapshot instead of queueing without end.
- **Framing.** One byte for the kind, four for the length, then the body; a length over a fixed
  ceiling is refused before anything is read. After the proof (7.9) every body is locked with an
  authenticated cipher of `ring`, one key per direction and a counter, so a frame that is altered,
  replayed or out of order is refused. Terminal bytes are joined into frames of up to 16 KiB before
  they are locked, by the rule the page's stream already uses (7.4).
- **Control messages are JSON; bytes are raw.** Measured in experiment E19:

  | Message | JSON | MessagePack, named fields | A compact positional format | Raw frame |
  |---|---|---|---|---|
  | a session-state message, size | 171 B | 127 B | 13 B | |
  | the same, encode and decode | 523 ns | 440 ns | 36 ns | |
  | a 1 KiB terminal chunk, size | 1,428 B (bytes as base64) | 1,069 B | 1,032 B | 1,041 B |
  | CPU per MiB of terminal output | 1.19 ms | 0.25 ms | 0.09 ms | 0.05 ms |
  | an old reader meets a field added in the middle | reads correctly | reads correctly | **reads the wrong value, silently** | |

  State messages come at most a few tens a second, so even JSON costs under 0.02 ms of CPU a second;
  there the deciding property is that a field can be added without breaking an older keeper, and
  that a released frame can be written and read by hand in a test. Terminal bytes are the bulk, and
  for them the table above shows only the encoding. **The whole road costs more**: locked and sent
  across a Unix socket, both ends counted, 1 KiB frames cost 3.1 ms of CPU per MiB and 16 KiB frames
  1.9 ms (PRIOR a reviewer's probe), about what parsing the same bytes costs (3 ms, MEASURED E20).
  The choice still holds, since base64 inside JSON would add 1.2 ms and 37% in size on top; and two
  cheap consequences follow. Frames are large (above). And the cipher is chosen on a number: of the
  two `ring` offers, locking a 1 KiB frame cost 0.35 ms per MiB with AES-256-GCM and 1.38 ms with
  ChaCha20-Poly1305 on this Mac. The compact positional format is the smallest and fastest and is
  rejected for control messages: it misread an added field without an error, and it could not read a
  tagged message list at all.
- **Versioning.** A keeper outlives app updates, so each side must read the other's older and newer
  messages. One protocol number in the greeting, which only rises; the proof, the greeting and the
  stop never change. Three of the obvious cases fail as JSON behaves by default (PRIOR a reviewer's
  probe), so the rules are these, each with a test:
  1. *Fields are added, never changed or reused, and every added field has a default.* A newer
     reader meeting an older writer otherwise fails on the missing field.
  2. *Every list of kinds has a declared "unknown" member*: the kinds of event, and every closed
     value inside a message (a life, a headline, a reason). An older reader then reads a newer value
     as "unknown" and counts it, where by default it would fail.
  3. *An unknown request is answered*, with a named code (`request-not-known`). Requests wait for
     their answer and the design has no timers, so "ignored" would leave the app waiting.
  4. *The start plan states the lowest fold version it needs.* A word table can use a column an
     older keeper does not know; the keeper would drop it silently, which is the very fault the
     positional format was rejected for. A keeper below that version refuses the start with a code,
     and the row says the keeper must be restarted first.
  5. *Every message kind of every released number has a hand-written committed frame*, for both
     sockets, and the candidate must read them all (5.10).
- **Tested without the app.** The crate's own tests: every message round-trips; committed frames
  read; a truncated, oversized, altered, replayed or reordered frame is refused; random bytes cause
  no panic; two ends joined in memory complete the proof. The keeper is driven by a test client over
  a real socket with the stand-in agent. And **one suite is written against the `KeeperLink` port
  and run on both implementations**, the holder inside the app and the socket, so "nothing above the
  port changes" is a test and not a hope.

No library is added for this: `serde_json` and the app's crypto library are already linked (`ring`
when this was written, aws-lc-rs since 2026-12-21; see Revisions).

#### 3. The boundaries that are JSON-RPC already

- **The tool server** speaks the Model Context Protocol over standard input and output. Its tools
  are a public contract in `surface/tools.json`; a change needs a decision record and passes the
  existing differential and consent tests.
- **The agent protocol** is spoken to an agent program over standard input and output, today by the
  page and after B0 by the turn engine's protocol runner. Its messages are the protocol's, not
  Atlas's.

Both stay as they are. **How their types relate to the contract: three wire vocabularies, one set of
rules underneath.** The page's commands are entries of `atlas-contract`; the tool server's tools are
the schemas in `surface/`; the agent protocol's lines are `serde` types owned by the turn engine and
pinned by hand-written goldens (B0a). A tool and a command that answer the same question call the
same function of a rule crate, which is the in-flight spec's whole purpose. What they never share is
a wire type: `mcp-server` does not depend on `atlas-contract`, and `surface/` is not generated from
it (one line in the check of 9.2). The reason is that each has its own caller and its own pace: an
outside agent can keep an old tool server alive across an update, while the page and the app always
ship together.

#### 4. What would change the answer

A second caller: a command-line program returning, an optional Layer 2 service, a remote host.

| Then added | Why it is a local change |
|---|---|
| A function `dispatch(name, input as JSON, caller)` | every typed command is already one closure over a domain service and a typed input, built by the `command!` macro; the macro can emit the second form for each entry, and the table of names already lists them |
| A row in the table of doors (5.8) with the list of entries that caller may use, and its test | entries are named; a caller's list is data. Commands still on the legacy list are not reachable by the new caller, which is the safe default |
| That caller's transport | for another local program, the keeper's framing and proof are reusable; for anything that leaves the machine, a decision of its own under the six trust promises |

What would not change: a command's name, its types, any page code, any domain crate. Ids instead of
paths (3.6) and signals without content (5.5) are what make the commands safe to offer to a second
caller at all.

#### Rejected

| Alternative | Licence | Why not |
|---|---|---|
| A general RPC framework over HTTP/2 with a schema language (`tonic` 0.14.9 with `prost` 0.14.6) | MIT; Apache-2.0 | a server on a port (Atlas has a gate against any listening port), an async runtime in every program that speaks it (the terminal crates forbid one), a second schema language beside Rust types, and the page cannot call it without a proxy |
| A Rust-to-Rust RPC library (`tarpc` 0.38.0) | MIT | needs an async runtime; its schema is a Rust trait, so it cannot serve the page; versions are tied to code, and a keeper must outlive app updates |
| A JSON-RPC server library (`jsonrpsee` 0.26.2) | MIT | built for HTTP and WebSocket servers, which is a listening port; for a Unix socket with locked frames it would be bent out of shape |
| Typed bindings by `tauri-specta` (2.0.0-rc.29) | MIT | still a release candidate; refuses 64-bit integers (PRIOR E5). Would be the first thing to look at again on a stable release |
| A compact binary encoding for all keeper messages (`postcard` 1.2.0 and `rmp-serde` 1.3.1, both measured; `ciborium` 0.2.2, read only) | MIT OR Apache-2.0; MIT; Apache-2.0 | measured above: the positional one misread an added field; the self-describing one saves 26% on a message sent a few times a second. Raw frames already carry the bulk |
| A hand-built method registry with one dispatcher, validated input and a caller check, the shape a product with several callers needs | none (own code) | Atlas has one caller. This doorway was cut; it returns as the small generated function of part 4 the day a second caller exists. No source of the studied projects was opened for this section |

---

## 6. Page architecture

### 6.1 Layers

The six layers and their import rule stay. What changes is what each may contain.

| Layer | Holds | Must not hold |
|---|---|---|
| `shared/contract/` | generated types and the table of names | anything written by hand |
| `shared/lib/core-link/` | `call`, `open`, the signal fan-out, the fact-sheet store, the collection store, screen requests, the typed fake helper | any domain word |
| `entities/<noun>/` | how the page reads one domain: fact-sheet hooks, stream readers and pure selectors over generated types (acknowledging or closing a stream it reads is part of reading) | a call that changes anything |
| `features/<act>/` | one act of the person: the command it calls, the states of that call, its dialog | a rule that decides whether the act is allowed |
| `widgets/` | a region of a screen built from entities and features | a `call` or `open` of its own; an import of another widget (the view composes them) |
| `views/` | a screen: a layout of widgets and the address it reads | a business rule, a timer, a store |
| `app/` | the router, providers, the shell frame | an import of a feature made in order to relay for it |

Entities the work creates: `hosted-session`, `repository`, `conversation`, `standing-job` and `run`.
`vault-session` keeps its name until the in-flight spec's slice 3 rewrites it.

### 6.2 Four homes for state, and no fifth

| What | Home | Rule |
|---|---|---|
| Where the person is looking | the address (typed search params) | VERIFIED `architecture.md`, "URL contract" |
| A fact of the person's computer | a fact sheet or a collection, from Rust | never copied into another store |
| How the person likes a screen shown, on this computer | `definePreference` (exists) | never read by Rust to decide anything; a switch Rust must obey is a setting Rust owns |
| What is true only while a component is mounted | component state | |

The count of files that use `useSyncExternalStore` outside these primitives only falls.

### 6.3 One fan-out, two stores

- **One fan-out.** `core-link` opens the one signal stream and keeps the newest number per topic;
  from C1 it renews the lease for the topics of visible screens.
- **The fact-sheet store.** Keyed by name and ids. It knows from the generated table which topics
  make a key stale. One request in flight per key; a signal during the flight marks the key for
  exactly one more fetch; a reply built from older numbers than the store has seen is dropped. A row
  equal by content keeps its identity, so one changed row among forty redraws one row. No timer and
  no retry loop: a failure is a state the screen draws.
- **The collection store.** The page side of a collection stream. It is built by its first user, the
  open folder's stream (the in-flight spec's slice 3), not before.

### 6.4 Requests between screens

Today: at least six one-off mailboxes, one of which asks again every 200 ms for up to 15 s because a
request sent while its receiver is not mounted is dropped (problem 3.7).

- **To show something that should survive a reload or a shared link, put it in the address.**
- **To ask a screen to do one thing once, use the one queue:**

  ```ts
  sendToScreen(request)                 // goes to the destination's address and holds the request
  useScreenRequests('map', handler)     // receives each held request once: at mount, or on arrival
  ```

  A request is a member of one closed union: a destination, a closed word, and ids or plain values.
  The handler answers "taken" or a typed refusal, and the sender draws a refusal; nothing asks
  again.
- **A request may only show or open.** No request starts, types into, ends or approves anything;
  those need a press on the screen that owns the act.
- **One mailbox cannot move yet.** The map conversation's mailbox carries a first prompt that starts
  a turn (`agent-chat-intent.ts:8-15`, used by first run). After the turn engine is in Rust, the
  press on the first-run screen starts the turn there and the request only shows it. Until then that
  pair stays as it is and is named on the legacy list.

### 6.5 How a screen is built: Workshop as the example

```
views/work-status                       layout and address only; it composes the two widgets below
 ├─ (today's board, unchanged)          outside sessions; marks a process that is a hosted session
 ├─ widgets/hosted-sessions-panel       rows, the start press, the switch's line; takes the terminal as a child
 │    ├─ entities/hosted-session        sessions_list, built from HostedSessions; the reader of a terminal's output
 │    ├─ features/hosted-session-start         session_begin       exception "hosted-agent-terminal"
 │    ├─ features/hosted-session-end           session_finish, session_dismiss
 │    └─ "Open in Changes"              opens Changes for that repository; the row names the branch
 └─ widgets/hosted-session-terminal            draws one terminal; holds no call of its own
      ├─ entities/hosted-session        terminal_bytes (bytes), terminal_ack, terminal_detach
      └─ features/session-typing        terminal_keys (in order), terminal_resize
```

- **Two widgets that do not import each other.** A new import between two widget folders fails the
  repository's same-layer ratchet (`same-layer-cross-import-ratchet.contract.test.ts`: eight edges,
  "never raise a row"). So the view composes them: the panel leaves a place for the terminal and the
  view puts the terminal there.
- **A widget holds no `call` or `open` of its own** (6.1). The terminal widget reads bytes through a
  hook of `entities/hosted-session` and types through `features/session-typing`.
- **Headline for both people:** each hosted agent, its worktree and branch, and in words whether it
  needs the person and why. No path, process id or protocol word.
- **Detail for the developer, behind an open:** evidence, the event counter, helpers, the process,
  the environment source, the exact folder; a press that copies that detail as text for a bug report
  (counters and codes, never a terminal byte or an environment value); and, once for the panel, the
  Mac's free memory from the Machine domain's existing reading. One agent tool process held 922 MB
  on this Mac (PRIOR a reviewer's reading), so the limit a person meets first is the Mac's, and
  Atlas should show it.
- **Nothing is computed for a surface that is not drawn**: the terminal widget and its library load
  only when a terminal opens; the pane keeps one terminal object and shows one session in it at a
  time, and a session that is not on screen has no open stream (section 18); a sheet is fetched only
  while a hook that reads it is mounted.
- **Reviewing is one press away** (problem 1.12), in the simple form the owner chose: the press sets
  the Changes screen's repository to the row's repository and opens Changes; the row itself names
  the branch, so the person knows what to look for. The Changes screen keeps its repository as a
  remembered choice of its own today (`ChangeBriefingPage.tsx:55`) and briefs a repository by
  period; it has no view of one worktree. The press writes that one remembered choice through a
  small shared function and navigates. Opening Changes on one worktree, with ids in the address, is
  the later slice of 7.10.
- **The quit question is drawn by the shell**, not by Workshop, because the person can press Quit on
  any screen (7.7).

---

## 7. Workshop terminals (goal 1)

This section is the terminal design. What its experiments measured is kept as evidence (7.11), and
the process boundary that lets agents survive a quit is the next step (7.9).

### 7.1 The first version, and what it gives up on purpose

| The first version does | It does not, yet |
|---|---|
| start the person's agent tool in a real terminal, in an existing worktree, on a press | create a worktree |
| show the live terminal and carry what the person types | pass a first prompt, or compose any input |
| say on each row whether the agent needs the person and why | let the person answer from the row; the terminal is where they answer |
| name the branch on the row and open Changes for that repository in one press | open Changes on one worktree; show a diff inside Workshop; merge or clean a worktree |
| end a session and every program Atlas can list under it, with `SIGTERM` | force-end with `SIGKILL` |
| ask once before Atlas's own Quit ends agents | survive Atlas quitting: **agents end when Atlas quits, updates, is rebuilt or crashes** |
| go to the next session that needs the person with one key, the longest wait first (problem 1.15) | answer from a notification |
| show one terminal at a time | show two to four side by side (problem 1.14): slice W4, right after W3 (section 14) |
| run on macOS | run on Windows or Linux: one honest line there |

**System notifications** (problem 1.16), from step 2, when rows can say why, and only after the
person turns them on in the app's Settings, in its Terminal section (the hold of 2026-08-24, `docs/DECISIONS.md:5279`, narrowed by
record 1 with its four no-gos kept): one notification when a session starts needing the person,
naming the reason; none for a finished turn, a helper, or a request the agent tool approved by
itself, unless the person also turns finished turns on. A body holds the branch and a fixed
sentence, never vault text or agent output; a click focuses Atlas and opens that session's
terminal and sends nothing. The fold
already knows each of these (3.7), so the rule is a function of a status change and is tested on
the stand-in agent's scripts. Users of other tools turn noisy notices off and then miss real waits
(REPORTED).

Terminals are held **inside the app process**. That removes, from the path to the first screen, the
separate program, the keychain secret, the proof and the locked frames: three security slices that
pay only for survival, which the first version does not offer. The seam for adding them later is
fixed on day one: `hosted-sessions` talks to terminals only through the `KeeperLink` port, whose
calls are shaped as messages.

### 7.2 Parts

| Part | Kind | Holds |
|---|---|---|
| `session-terminals` | foundation: the only crate that opens a terminal, starts a program in it or signals one | PTYs, one reader thread and one writer thread per session, the screen model, the query responder, the snapshot writer, the environment capture, the end rule, the notice socket's listener. No async runtime |
| `session-progress` | rule | the status types and the headline table of 3.7 (final from step 1); the fold from words and keys to status; the parser that says which typed bytes are a key |
| `hosted-sessions` | service | the app's list of sessions and their ids, the topic, the domain functions behind the commands, the tool adapters (each builds a start plan), the `KeeperLink` port **and the message types it carries**. No separate protocol crate yet: a crate for a wire that does not exist would have one caller. `keeper-protocol` is cut out of this crate in the slice that adds the wire (S1) |
| the terminal holder, `src-tauri/src/terminal_holder/` | a module of the app crate | the in-process implementation of `KeeperLink`. It owns the `session-terminals` objects, runs each session's fold, feeds the fold with words from the notice socket and keys from what is typed, and reports a status only when it changed. It is in the app crate because it needs the terminal crate, which a service crate may not depend on. This code becomes the keeper's body in step 4 |
| `notice-helper` | program, standard library only | sends one token and one word, drains its input unread, exits |
| `stand-in-agent` | test program, never bundled | a scripted program that behaves like an agent tool at the terminal and hook level, and knows at every step what is truly open |
| page | `entities/hosted-session`, `features/hosted-session-start`, `features/hosted-session-end`, `features/session-typing`, `widgets/hosted-session-terminal`, `widgets/hosted-sessions-panel`, the shell's quit question | 6.5 |

Commands and streams (entries in the table of names):

| Entry | Kind | Does |
|---|---|---|
| `sessions_list` | fact sheet, built from `HostedSessions` | every hosted session with its status, repository, worktree and tool; whether the switch is on; the limit |
| `session_begin` | command | starts one session (7.3) |
| `session_finish` | command | the end rule (7.7); answers how many programs were ended and how many are still running |
| `session_dismiss` | command | removes an ended or lost row and frees its screen |
| `sessions_switch_set` | command | turns hosted terminals on or off on this computer |
| `terminal_bytes` | byte stream | opening it attaches this window to one session: a snapshot, then live bytes |
| `terminal_ack` | command | the page says how many bytes of that attachment it has drawn, as a running total |
| `terminal_detach` | command | closes the attachment |
| `terminal_keys` | command, in order | carries typed bytes |
| `terminal_resize` | command | |
| `quit_question` | fact sheet, built from `QuitQuestion` | whether Atlas is asking before quitting, and how many agents would end |
| `quit_answer` | command | quit, or stay |
| `signals_open` | stream | the one signal stream |

One sheet, not two. Splitting a session's `activity` into a second sheet and topic was weighed:
forty rows are 13 KiB (MEASURED E21), and a word that changes no headline publishes no signal (5.5),
so the split would solve nothing here. It belongs to the board of fifty worktrees (C1), if that
board's own count test asks for it.

### 7.3 Starting a session

1. **The press is the consent, for that one session.** The start dialog names the worktree's folder
   and the tool and says, one sentence each: this program can change files in this folder as it
   would in your own terminal; it ends when Atlas quits; Atlas does not read what you and it say. In
   a development build one more: this build restarts when its code changes, and agents started here
   end then. No standing "work here" grant is stored: the program is not sandboxed, so a stored
   grant would promise a limit nothing enforces. The source grant stays read-only source access;
   Atlas itself writes nothing in the folder.
2. **The switch.** Hosted terminals are off until the person turns them on, on this computer. The
   control is a line in the panel itself ("Agent terminals are off on this computer", with one press
   that opens the same three sentences and a confirm). `sessions_switch_set` writes one value into
   the settings file Consent owns. Turning it off refuses new starts and leaves running sessions
   alone until they are ended. Its default may turn on after the walk on a beta
   ([slice plan](./2026-12-01-atlas-core-slices.md), R2).
3. **Where.** The first version mints no ids for repositories or worktrees (section 14).
   `session_begin` names its place the way Workshop's eight commands do today: the repository's
   path, which Rust proves again against the folder grants (`canonical_source_root`), and **the
   worktree's own id in Git**, which the Workshop board already shows. Rust reads the worktree list
   itself and takes the folder from Git's answer, by the rule Workshop already uses for a worktree
   outside the granted folder (`points_back`). So the page never sends a folder to start in, and an
   id Git does not list for that repository is refused. Every other session command takes a session
   id only. This adds one path parameter of the existing kind to the count of 149; it leaves with
   the others in C1.
4. **Which program.** The app resolves the tool's fixed name to an absolute path with the lookup the
   Agents screen already uses (`acp/detection/command_lookup.rs`), so both screens name the same
   program, **with the captured shell's `PATH` (step 5) as the lookup's inherited `PATH`**: a tool
   found only on that `PATH` is found, and with two candidates the first on that `PATH` wins, as
   in the person's own terminal.
5. **The environment is the person's shell's environment at login, started from a seed.** The shell
   named in the account record runs once as a login and interactive shell, **in the person's home
   folder**, with one constant command that prints its environment between two markers; the command
   is called by its absolute path, because an interactive shell may have an alias for it. Its own
   environment is a seed: home, user, log name, shell, temp folder, terminal type, a UTF-8 locale
   built from the system's language and region, and the login session's `SSH_AUTH_SOCK`. Login-only
   misses the folders where agent tools live (PRIOR E11: `claude` not found; with interactive,
   found; 0 of the app's own variables reached the capture). What it does not give: variables a
   per-folder hook would set on entering the worktree; the dialog's detail says so. The command text
   holds none of the person's data, so there is nothing to inject. A capture that hangs falls back
   to login-only, then to the seed, after a limit tested with a clock the test owns; the row's
   detail says which it got. **The capture is taken once for the app's run** and kept in memory only
   (never on disk, never in a log): one capture took 0.53 s on this Mac (PRIOR a reviewer's probe),
   which every start would otherwise pay. The start dialog's detail says when it was taken and has
   one press that reads the shell's settings again, for after the person changes their profile.
   Tested with zsh and bash; another shell takes the same path and the same fallbacks, and gets its
   own test when a person asks. `TERM=xterm-256color`, `COLORTERM=truecolor`, `TERM_PROGRAM` Atlas's
   own name, plus two variables of Atlas's: the notice socket's path and the session's token.
6. **The start plan.** The tool's adapter in `hosted-sessions` builds: the program, an argument
   array, the folder, the hook entries, and the word table (7.6). The plan is data that travels with
   the start request. That is what will let a keeper that never updates while an agent lives start a
   new session the way a newer app says, and fold a word it has never seen.
7. **Started directly.** `session-terminals` starts that file with the argument array, in the
   folder, as the leader of a new terminal session, **and records the program's process id together
   with its start time, read from the kernel at once** (7.7 needs both). No shell parses a command
   line, so a branch or folder name cannot become a command (PRIOR E15: the program the PTY holds is
   the agent itself, leader of its own process group).
8. **No first prompt in the first version**, and no label passed to the agent: nothing the person
   typed appears in a process's arguments. This is worded as a property of the first version, not a
   standing promise.
9. **Trust is the person's.** In a folder the person has not trusted, the agent tool shows its own
   trust dialog before any hook runs, with "No, exit" preselected (PRIOR E2; MEASURED E17). Atlas
   never answers it. Two consequences are designed in: the row says "no word from this agent yet:
   look at its terminal" from the first moment (3.7, headline 2), and opening or focusing a terminal
   never sends a key.
10. **A limit on sessions and a hard ceiling on memory.** The limit is 40 sessions, the person's own
    number. **Each session's terminal may hold at most 10 MiB**, counted the way an allocator
    counts, for everything its screen model and parser keep; forty hold at most 410 MiB and, at
    ordinary widths, half of that (200 MiB by the allocator, 140 MB resident). History is 1,000
    lines and is cut early when a session reaches its ceiling. How the ceiling is kept is in 7.4;
    the numbers and the check are in section 18 (MEASURED E20, E24).

### 7.4 Bytes: from the agent to the screen

```
agent ──PTY──► reader thread ──► screen model (always; it also answers queries)
                    │
                    └──► if attached: buffer ──► terminal_bytes stream ──► terminal widget
                                         ▲                                        │
                                         └──────── terminal_ack (bytes drawn) ◄───┘
keys ──► terminal_keys (in order) ──► the fold's key parser ──► writer thread ──► PTY
```

- **The reader never sleeps in its loop.** macOS hands a PTY reader about 1 KiB per read; pausing 2
  ms after each short read cut throughput from 5.2 MB/s to 0.3 MB/s (PRIOR E3). A reader with
  nothing to read is blocked in the kernel and costs nothing: forty idle terminals used no
  measurable CPU in ten seconds (MEASURED E23).
- **Only an attached terminal streams.** A session nobody looks at sends status only.
- **Attaching and letting go are explicit.** Opening `terminal_bytes` for a session attaches this
  window to it and **replaces this window's earlier attachment to that session**, so a reload cannot
  leave two. `terminal_detach` closes one. When a window's page loads again, the shell drops every
  stream and attachment of that window before the new page asks for anything; the criterion is a
  count: after two reloads the fan-out and each terminal hold one sink for that window. Whether a
  Tauri channel tells Rust that its page is gone is not known; the contract seed proves it either
  way, and the design does not depend on it.
- **One answerer, and it is the model.** An agent's interface asks its terminal questions at
  start-up (device attributes, keyboard-protocol flags, name and version, a private query; PRIOR
  E9). The model answers attached or not, so an agent started with no window open gets the same
  answers as one being watched. The page's terminal answers nothing: as shipped it answered 5 of 9
  queries with different text than the model, and with query hooks registered on its parser, 0 of 9,
  with output and typing untouched (PRIOR E10). A small responder adds what the model leaves: name
  and version (Atlas's own, never another terminal's) and colours. An unknown query gets no answer,
  as on any terminal. **Answers waiting to be written are capped at 64 KiB a session; past the cap
  they are dropped and counted.** A program that asks and never reads its input would otherwise
  queue them without limit, outside the memory ceiling: 4 MiB of one common query produced 6.7 MiB
  of answers (PRIOR a reviewer's probe).
- **Every event the model can raise has one allowed reaction, written as a table in the slice and
  tested row by row.** The ones that matter for safety: a program asking to **read the clipboard is
  never answered** and one asking to **write the clipboard is ignored** (the answer would be the
  person's text, handed to whatever program asked); a request to report the window title is not
  answered; a title a program sets is not kept; a synchronized update is held for at most its
  deadline (below); the bell is ignored. Answers to the queries above are written back and are made
  only of Atlas's fixed values.
- **The responder never echoes text a program supplied.** A program of the person can write a query
  onto another session's terminal device (PRIOR E14), and the answer goes into that session's input;
  an answer made only of Atlas's fixed values gives it nothing to plant.
- **Attach is a snapshot, then live, cut at one position.** The snapshot is taken while the model's
  parser is between sequences, at one byte position in the stream; live bytes start from that
  position. It restores the screen, history, the alternate screen, the four mouse modes, focus
  reporting and bracketed paste (PRIOR a reviewer's probe: a real agent runs in the alternate screen
  with mouse reporting on). **The model library has no writer that turns its grid back into bytes;
  this slice writes one**, and it is the largest single piece of the screen slice. Criterion:
  attaching at every byte offset of a hand-written start-up stream ends in the same screen, with no
  byte twice and none missing.
- **A slow or hung page never slows an agent.** The page sends `terminal_ack` with the total it has
  drawn. Past 256 KiB of unacknowledged bytes the stream stops and, when the page catches up, sends
  a fresh snapshot. The model is the truth, so dropped bytes lose nothing; no query needs rescuing
  from the gap, because the model saw every byte.
- **Libraries.** Model: `alacritty_terminal` 0.26.0 (Apache-2.0), chosen by measurement in P3 (section 14, decision 4). PTY: `portable-pty` 0.9.0 (MIT).
  Drawing: `@xterm/xterm` 6.0.0 (MIT) with `@xterm/addon-unicode11` 0.9.0 (MIT) switched on, because
  without it 5 of 15 everyday strings (emoji, some symbols) ended in a different column than the
  model's (PRIOR a reviewer's probe). The graphemes add-on is not used. The WebGL renderer is not
  used: the map allows one live WebGL context (`.claude/rules/design.md`). That rule is the whole
  reason. The memory figures E22 took for WebGL were software drawing in a headless browser and say
  nothing about a Mac's graphics process.
- **Frames to the page are counted.** The largest CPU cost of an attached terminal is how many
  frames cross, not how many bytes: 56 ms per MiB at 1 KiB frames against 4 ms at 16 KiB (PRIOR E6's
  own table), and inside the web terminal 19 to 22 ms against 6 to 9 (PRIOR a reviewer's probe). The
  rule has no clock: **a frame leaves at once when nothing is unacknowledged; otherwise new bytes
  join the waiting frame, which leaves when it holds 16 KiB or when everything before it has been
  acknowledged.** So the echo of one key leaves at once and a burst travels in 16 KiB frames. The
  page writes frames into the web terminal as they come and acknowledges from the terminal's own
  write callback; it does not hold one frame back until the previous is drawn (that cost 108 to 512
  ms per MiB in the same probe). Budget 18 counts the frames of a burst.
- **A ceiling in bytes, not only in lines** (a cap in lines alone leaves the bytes unbounded). The
  library allocates history rows as one block of 1,000 whatever limit is set (VERIFIED
  `alacritty_terminal` 0.26.0, `grid/storage.rs:13`), and a cell is 24 bytes, so for a given size
  the rows cost an exact amount: 3.0 MiB at 120 columns, 5.0 at 200. Four things could still grow,
  and each has a rule.
  1. *Size.* The model is never wider than 250 columns or taller than 100 rows; a larger pane shows
     the terminal at that size.
  2. *What cells carry*: combining marks (decomposed Korean file names print this way) and link
     addresses. The session's reader keeps a meter: the exact size of the rows plus a walk over the
     cells that carry extra data. The walk runs before the bytes fed since the last one could, at
     their worst, fill the room that was left (48 bytes of memory for each non-ASCII byte, a little
     for each link), so plain ASCII output never causes a walk. Over the ceiling, the oldest history
     is cut and freed; if no history is left and it is still over, history is switched off; if the
     screen alone is over, the model is replaced by an empty one and the row's detail says so. A
     cell keeps at most 32 combining marks.
  3. *Strings the parser keeps.* Its buffer for a string sequence has no limit in this build
     (VERIFIED `vte` 0.15.0, `lib.rs:64`), so a guard in front of it cancels a string longer than 4
     KiB. A title a program sets is not kept at all: the library would keep a stack of up to 4,096
     of them, and Atlas shows none.
  4. *Rows after the pane is widened* keep up to twice the capacity they need. When that would not
     fit, the model is built again at the exact width from its own snapshot, the one the page's
     attach already uses. With these, the worst of 22 fixtures (wide, tall, every cell with marks, a
     new long link on every cell, a pile of half a million marks on one cell, a string that never
     ends, titles pushed without end, resizes both ways) peaked at 9.64 MiB a session and one
     rebuild at 10.46 for its moment, against 13.6 to 15.5 MiB and no bound without them (MEASURED
     E24; PRIOR a reviewer's probe). The guard and the meter cost CPU: 4.3 ms per MiB of ordinary
     output against 3.0 without, and up to 16 ms per MiB when every cell carries marks.
- **Synchronized updates.** Agent interfaces draw inside "synchronized update" marks, and the parser
  holds such an update back until its end mark, in a buffer of 2 MiB that it reserves for every
  session (VERIFIED `vte` 0.15.0, `ansi.rs:39`, `:263`). Three rules. The 2 MiB is counted in the
  ceiling: it is reserved, and only the part a program really fills is ever touched. An update is
  applied early whenever the meter is due, so it cannot hide bytes from the walk. And the library's
  deadline is kept: an update whose end mark has not come after 150 ms is applied anyway. **That
  deadline is the one place a reader waits on a clock, and it runs only while an update is open**;
  with none open the reader is blocked in the kernel as before. In tests it runs on the test's
  clock, through the library's own timeout hook.
- **A replay test** guards the pair: hand-written start-up bytes go through the model, the model's
  snapshot goes through the page's terminal headless, and the two screens match cell for cell,
  cursor column included. Fixtures are written by hand or by the stand-in agent, never recorded from
  a real agent (another vendor's screen text and the person's account name; PRIOR a reviewer's
  probe).

### 7.5 Typing

- **Order.** Commands run off the main thread and can finish in either order; a paste followed by
  Enter is several writes. `terminal_keys` is called in order (5.4): the page sends the next write
  when the previous resolved and joins what queued meanwhile. One write carries at most 64 KiB, so
  that is also the most typed input the holder keeps for a program that does not read; a longer
  paste goes in pieces. Criterion: 10,000 one-byte writes reach the stand-in agent in order.
- **Which bytes are a key.** `session-progress` parses the input side: Enter, a digit, a lone Escape
  and Ctrl+C are keys; a mouse report, a focus report, an arrow or other control sequence, and
  anything inside a bracketed paste are not (PRIOR a reviewer's probe). What a key does to the
  status is in 3.7: Enter or a digit removes an open `Approval` and marks other open dialog
  reasons as touched; Escape or Ctrl+C removes every open dialog reason, and while the agent works
  records that a key was pressed. It is parsing code on a security surface: built on Opus, with an
  independent review.
- **Focus.** A real agent switches on focus reporting and mouse reports, and the snapshot restores
  both. So the rule is not "a click sends nothing". It is: **the click that gives a terminal focus
  sends no mouse report; opening a terminal sends nothing; and a focus report is never a key.**
- **The page can type into any hosted session**, so a script running in the page would be the
  person's keyboard. The guards are the content policy that already allows no script but the
  bundle's own, cells drawn as text and never as markup, and no link opened from terminal output
  without a press (4.3).
- **The extended keyboard option of the model is off** in the first version, so Shift+Enter reaches
  the agent the way the typing probe finds it works.
- **Korean.** The typing probe runs before any terminal code, in the real WebView with the real
  content policy, **with the owner typing**: each syllable commits once; Enter while composing does
  not send early; Shift+Enter makes a new line; a multi-line paste arrives as one paste; the wheel
  scrolls inside the agent; text can be selected and copied.

### 7.6 Words: how Atlas hears an agent

1. **Hooks for this session only, on the command line; no file written.** The Claude Code adapter
   passes `--settings '<json>'`. In a real terminal session the hooks fired and were added to the
   person's own (PRIOR E2; MEASURED E18). The tool's settings file is byte-identical before and
   after (a gate).
2. **The word is an argument.** Each hook entry's command is the helper's quoted path and one word;
   matchers split one event into several words, so the helper learns the kind without reading the
   payload (PRIOR E9, with a helper path containing a space).
3. **The helper reads nothing.** It sends the token and the word, drains its input unread and exits
   (a hook that exits without reading leaves the agent writing into a closed pipe). Run as an agent
   runs it: 3.5 ms (PRIOR E4). Hook entries are `async`, so they add nothing to the agent's work and
   replace none of its dialogs (PRIOR E15, E18). **Because they are `async`, two words fired a few
   milliseconds apart can arrive in either order**; the rules of 3.7 are written so the row after
   both is the same, and a test swaps every adjacent pair (the pairs allowed to differ are listed
   there, each with its reason).
4. **The notice socket** is a Unix socket held by the app process in the first version, in a folder
   of mode 0700 under app data, one folder per build channel (`release`, `dev`, `verify`). **Its
   file name is new for every run of the app**, and at start the app removes every other socket file
   in its channel's folder, so a file left by a crash is never mistaken for a live socket. It
   accepts one short line: a session's token and a word of bounded length and a fixed alphabet. It
   answers nothing, has a read limit and a size limit, and can only move the status of the session
   whose token is shown. Socket paths are limited to 104 bytes on macOS; for a long home path the
   folder is instead `atlas-sessions-<channel>` in the person's own per-user temporary folder, mode
   0700, or the socket is not created and rows say so (PRIOR E4). Only the socket moves: the line
   file of 7.7 always stays under app data, never in the temporary folder.
5. **The word table is data in the start plan.** For each word: raise a reason, release a reason,
   release the turn reasons, working, quiet, activity, a helper started or finished, whether a raise
   counts as "from a notice", whether a turn opens or closes, and whether reasons are counted. The
   fold engine in `session-progress` validates a word's form and applies the row it was given for
   that session; a word with no row is ignored. A new reason, a changed hook or a third agent tool
   changes an adapter's table and nothing else. Folding one word costs 16 ns (MEASURED E21).

The Claude Code adapter's table. "Seen" means in a real turn; "read" means in the tool's hooks
reference only (its public hooks documentation). A "read" row can change without touching the
engine.

| Hook entry | Word | Effect | Evidence |
|---|---|---|---|
| session start, matcher `startup`, `resume`, `clear` | `session-start …` | first word; releases everything; quiet; raises `AwaitsPrompt`; `turns` to zero | seen E9, E15, E18 |
| session start, matcher `compact` | `session-start compact` | activity | read |
| a prompt was handed to the agent | `turn-began` | a turn opens; working; `turns` plus one; releases the turn reasons, anything only a notice raised, and touched dialog reasons. **It also fires when a background helper's result is handed to the agent, with nobody typing** (seen E18), which is why the word says what it means and not who typed | seen E15, E18 |
| approval asked, matcher: every tool except the question tool and the plan tool | `approval-asked` | raise `Approval` | the event: seen E15, E18, also inside a helper. The excluding matcher: read (a matcher with other characters is a JavaScript regular expression); see "The matchers" below |
| approval asked, matcher on the question tool | `question-asked` | raise `Question` | the event: seen E18, **the question tool arrives as an approval request that names that tool**. The matcher: read |
| tool finished, matcher on the question tool | `question-closed` | release `Question`; working if a turn is open | the event: seen E18. The matcher: read |
| approval asked, matcher on the plan tool | `plan-offered` | raise `PlanDecision` | read |
| tool finished, matcher on the plan tool | `plan-closed` | release `PlanDecision`; working if a turn is open | read |
| the tool refused a request by itself | `approval-denied` | release `Approval`; if none is open, cancel the request that arrives next (the two can swap) | read |
| tool finished, any other tool | `tool-finished` | activity; working if a turn is open or a helper is alive; releases touched dialog reasons. **Releases nothing untouched** | seen E15, E18 |
| a tool server asks for input | `tool-input-asked` | raise `ToolForm` | read; it did **not** fire for the question tool (seen E18) |
| that request answered | `tool-input-closed` | release `ToolForm` | read |
| reply finished | `reply-finished` | the turn closes; releases the turn reasons, anything only a notice raised, and touched dialog reasons; **releases no untouched dialog reason**. With no helper alive and no dialog reason open: quiet, and raises `AwaitsPrompt`. Otherwise remembered, and applied when the last helper has finished and the last dialog reason is gone | seen E18: it fired while a helper ran with an approval open inside it. Not sent after the person interrupts (read) |
| reply failed, matcher on the limit kind | `reply-failed limit` | the turn closes; quiet; raise `ReplyFailed` | read |
| reply failed, matcher on the sign-in and account kinds | `reply-failed sign-in` | the turn closes; quiet; raise `SignIn` | read |
| reply failed, any | `reply-failed` | the turn closes; quiet; raise `ReplyFailed` | read |
| notice: a permission prompt has waited | `notice permission` | raise `Approval`, marked from a notice, **only when no dialog reason is open** | seen E18, twice: 6.0 s after the request, for an approval and for a question alike, naming neither tool nor agent. Each keystroke puts it off (read). That it is the only signal of a sandboxed command's network prompt: read |
| notice: idle after a reply | `notice idle` | helpers to zero; a remembered reply is applied; raise `AwaitsPrompt` if nothing is open | read (the reference: about 60 s after a reply with nothing typed, only when no background helper is running, and in a terminal only when the person seems away); not seen in 50 s of quiet after a reply (E18) |
| notice: a tool server's form has waited | `notice tool-input` | raise `ToolForm`, from a notice, if no dialog reason is open | read |
| notice: a usage limit ended while the Mac slept | `notice limit-ended` | raise `LimitEnded` | read |
| a helper started | `helper-started` | helpers plus one; takes back a reply applied just before it | seen E18 |
| a helper finished, matcher that needs a non-empty helper type | `helper-finished` | helpers minus one, never below zero; at zero, a remembered reply is applied | seen E18 for the real helper. The filter: read (the reference says a matcher that names helper types does not match an empty one). It is needed: a finish with an empty type, for a helper that never started, arrived about one second after each finished reply (seen E18, twice) |
| *from the terminal:* Enter or a digit while a dialog reason is open | | `Approval` is removed; the other dialog reasons stay and are marked touched; `key_unheard` is set (3.7) | seen E15, E18: after "yes" a tool-finished followed; after a denial **nothing followed**; the question closed with its own word |
| *from the terminal:* Escape or Ctrl+C while a dialog reason is open | | every open dialog reason is removed; `key_unheard` is set | read: no closing word and no reply-finished follow a dismissal |
| *from the terminal:* Escape or Ctrl+C while working, no dialog reason open | | `key_unheard` is set | read: no reply-finished follows an interrupt |
| *from the process:* it exited | | `life` | seen E12, E16, E18 |

Not registered: session end (`/clear` fires session end and then session start, PRIOR E9; a signal
gave a session end with the reason "other", MEASURED E18; `Ended` and `Failed` come only from the
process), tool-about-to-run in general, tool batch finished.

**The matchers, and the table kept in reserve.** In the paid turn the approval, tool-finished and
helper-finished entries had no matcher; the events were seen, the split by matcher was not. Three
things follow.

1. *How a matcher is tested without an agent.* The adapter's hook entries are a golden file. A test
   in the page's test runner, which has JavaScript's own regular expressions, reads that file and
   applies the reference's rule (a matcher of plain letters is an exact name; anything else is a
   regular expression) to a list of tool names: the question tool, the plan tool, a shell tool, a
   tool-server tool, and an empty name. It fails unless exactly one approval entry fires for each
   tool name and the helper-finished entry does not fire for the empty one. That proves the strings
   mean what the table says under the stated rule; it does not prove the tool applies the rule.
2. *A second table, built only from forms that have run.* The approval entry with no matcher sends
   `approval-asked` for every tool, the question tool included; the question tool's own entry sends
   `question-asked`; helper words count nothing. Under it a question raises both reasons and the row
   says "Waiting for your answer" (the headline order puts `Question` first); reasons are not counted; a
   reply that finishes while a helper works says "Replied" until the helper's next word. It is a
   second data file for the same engine.
3. *Which one ships is the first thing the walk on a beta decides* (slice R2): one approval of a
   shell command must raise `approval-asked` and one question must raise only `question-asked`. If
   either fails, the reserve table ships.

**The paid turn as a test.** The order E18 observed is written out by hand as eighteen words with
the headline expected after each (it holds no text of the conversation; the
[slice plan](./2026-12-01-atlas-core-slices.md), section 12, has the list), and the fold must give
those headlines: "Ready. Waiting for your first prompt", "Working", "Waiting for your approval" from the
helper's request **through** the main reply's finish, "Key pressed. No word
since" after the key, "Working" on the tool's finish, "Replied" for the instant between the helper's
finish and the turn its result begins, "Waiting for your answer" through the key that answers it,
"Working" on its closing word, "Replied. Waiting for your next prompt", "Ended".

**Assumed about dialogs.** A dialog of the tool is answered by keys. If a tool ever takes a mouse
click as an answer, a word-raised reason would stay until the next key or prompt; that tool's
adapter would then mark presses inside a dialog as keys.

**Volume.** A busy agent made a median of 4 tool calls a minute and at most 8 in any 10 s (PRIOR
E4). Forty busy sessions are about 3 words a second, 32 if all peak together; helpers were not
counted (ASSUMED up to three times more).

**Codex** (read, nothing run): the same family of events including a permission request; a hook from
outside managed settings is skipped until the person trusts it once. Its adapter passes hooks as a
configuration override, never skips the trust step, and its rows show headline 2 until the person
has trusted the hook. The helper's command line is the same for every session, which keeps that
trust.

### 7.7 Ending a session

**The rule: Atlas ends every program it can list under a session it started, and says plainly that
programs an agent detached earlier may not be seen** (the owner's answer of 2026-12-01).

**Why the rule is anchored on the root.** Listing "members of the root's process group" and
signalling every listed pid whose start time has not changed *since the listing* is not safe. Once
the agent has exited and been collected, its number is free. A probe got the same number back as an
unrelated program leading a group of that number after 99,181 forks, and that stranger passed such a
check (PRIOR a reviewer's probe). Forty agents running builds make that many processes in well under
an hour. The rule is written so it cannot happen:

1. **At spawn** the root's process id and its start time are recorded (7.3).
2. **The root is watched without being collected.** Its exit is noticed, which is what turns the row
   to "Ended" or "Stopped with an error", by a wait that leaves the child in place (the
   system's wait with its no-collect flag, on a thread asleep in the kernel; the PTY library's own
   wait would collect it and is never called). Atlas does not collect it until the session is ended
   or dismissed. While it is not collected its number cannot be given to another program.
3. **What is listed depends on what is still certain.**

   | The root is | Listed |
   |---|---|
   | alive, and its number still has the start time recorded at spawn | programs under it by parent, members of its process group, and programs whose terminal is the session's terminal |
   | exited but not yet collected | members of its process group and programs on the session's terminal (its children were handed to the system at its exit) |
   | already collected, or its start time is not the recorded one | programs on the session's terminal **only**, which is safe while Atlas still holds that terminal open |

   Each listed program is recorded with its pid, start time, owner and parent.
4. The PTY closes, which ends what runs in the terminal's foreground.
5. `SIGTERM` to each listed program still alive, each after the check the ninth written exception
   already states as its "Never" row: **never** pid 1 or less, Atlas or one of its ancestors,
   another user's process, or a pid whose start time, owner or parent changed since the listing.
6. The root is collected. **End then waits for the listed programs to go, for at most two seconds**
   (the test's clock in tests), and answers as soon as none is left or the time is up. The result
   reports how many programs were ended and **how many of the listed ones are still running** (a
   program may ignore the signal). When Atlas quits, every session is signalled first and they share
   one such wait: Quit never waits once per session. The row then says, always, that programs an
   agent detached earlier may still be running and that Atlas cannot see them; if some listed
   programs did not end, it says how many, and they show as ordinary process rows. No result value
   means "nothing left", so no screen can say it.

**No `SIGKILL` in the first version.** A second press, "Force end", is left out. Neither end
experiment (E12, E16) showed a program that outlived the closing terminal and `SIGTERM`, so there is
no measured need, and it would widen what the record must excuse beyond decision `ed30a160` ("no
group signals, no `SIGKILL`"). What the first version goes beyond in that decision is one thing:
`SIGTERM` to programs listed under a session Atlas started, on the person's press. Record 1 states
it. Force end returns with its own evidence (7.10).

On a stand-in built the way real tools behave (each tool command in its own session), the listing
ended five of six programs; the sixth, left by a shell that had its own session and had already
exited, is found by nothing (PRIOR E16). That is why the sentence in step 6 is always shown.

**When Atlas goes away.** Six ways, and what the person is told in each.

| How Atlas stops | Asked first? | The end rule runs? | What a row says afterwards |
|---|---|---|---|
| **Atlas's own Quit**: the menu item, Cmd+Q, the tray's Quit, with a hosted agent alive | **yes, once**: "3 agents will end. Quit Atlas?" with Quit and Stay | yes, after Quit | nothing at the next start: the person was asked |
| **Closing the last window** (its close button or Cmd+W) with a hosted agent alive | **yes: it counts as Quit**, the same question | yes, after Quit; Stay keeps the window open | nothing: the person was asked |
| either of those with no hosted agent alive | no | nothing to end | |
| **Dock Quit, logout, restart of the Mac** | no: that path cannot be held (VERIFIED `src-tauri/src/lib.rs:491`: it skips the exit request) | yes, on the exit path, as conversations are ended today | nothing; the start dialog said agents end when Atlas quits |
| **Installing an update** | the update offer names how many agents will end; the press to install is the yes | yes, before the restart | nothing |
| **A development rebuild** (`pnpm desktop:dev` stops and restarts the app whenever a Rust file under the checkout changes, which a merge or a hosted agent editing Rust there also causes) | no | no; only the closing terminals reach the agents | **"Ended when Atlas stopped"** on each row that was alive |
| **A crash, a forced quit, a kill** | no | no | the same |

*How the question is asked.* Today Cmd+Q uses the system's own Quit, which cannot be held. Atlas
sets its application menu itself, the same items as the default menu with one change: Quit is
Atlas's own item with the same shortcut. It and the tray's Quit call one function. With no hosted
agent alive it quits at once. Otherwise it shows the main window and raises the `QuitQuestion`
topic; the shell draws the question on whatever screen is open. Quit ends every session by the rule
and exits; Stay closes the question. **A second Quit while the question is open quits**, so a page
that has hung cannot keep the person in.

*Closing the window.* The app handles no close request of its own today (VERIFIED: no
`CloseRequested` in `src-tauri/src`); a closed last window arrives at the exit request, where
conversations' agents are stopped under the comment "must not outlive the window" (VERIFIED
`src-tauri/src/lib.rs:487-501`). Read literally, hosted agents would end there with no question. The
owner's rule is that closing the last window with a hosted agent alive is a Quit. So the shell holds
that close, raises the same question, and closes only after Quit. **Hosted sessions are never ended
on the exit request**: only after the question's Quit, or on the final exit step, which every path
reaches. With no hosted agent alive, closing a window does what it does today.

*How a row can say something after a stop nobody chose.* While a hosted session is alive, one small
file under app data lists it: the repository, the worktree's id in Git, the tool and the start time.
**A line leaves in four ways and no other:** its session ends; an exit that ran the end rule removes
the lines of the sessions it ended; the person dismisses the row a line became; and at a start, a
line whose repository is no longer granted, or whose worktree Git no longer lists, is deleted
without being shown. A clean quit does not remove a row the person has not yet seen from an earlier
crash. If the app starts and finds lines, it stopped without quitting. Each line that still names a
granted repository and a worktree Git lists becomes a row with `life: Lost`: "Ended when Atlas
stopped" (detail: Atlas stopped without quitting, by a crash, a forced quit or a rebuild; the
agent's terminal closed with it; programs it left may still be running and show below as processes;
to continue, start the agent in this worktree again and use its own resume). The person dismisses
the row. The file holds no word of any conversation, is display only, and a line another program
planted can at worst draw one such row. This is the one thing about a session that is on disk, and
record 1 adds it to what local-first promise 3 lists, in the same pull request. It is the smaller
harm: with nothing on disk and forty sessions, the person would have to remember which worktrees had
an agent.

*For the owner's own use.* A hosted agent that edits Rust in the checkout the development app runs
from restarts that app and ends every hosted agent. Until the first beta, start hosted agents in
other worktrees than the one `pnpm desktop:dev` watches, or from a built app.

### 7.8 What is stored, what is promised, what is excepted

| Where | What | How long |
|---|---|---|
| the channel's sessions folder (0700): `<app data>/sessions/<channel>/`, or the per-user temporary folder for a long home path (7.6) | the notice socket file, named anew for each run; no content | while the app runs; leftovers removed at the next start |
| `<app data>/sessions/<channel>/`, one file (0600), always under app data and never in the temporary folder | for each hosted session now alive: repository, worktree id, tool, start time (7.7) | a line until its session ends, or, for a session Atlas lost, until its "Ended when Atlas stopped" row is dismissed; the four ways a line leaves are in 7.7 |
| `<app data>/settings.json` (0600), owned by Consent | the terminals switch; whether notifications are on, and whether finished turns notify (step 2) | until changed |
| **nowhere** | terminal bytes, history, the screen, hook payloads, an agent's own session id, anything a person or an agent said | |

Local-first promise 3 gains one item, stated in record 1: which worktrees have an agent Atlas
started right now. Nothing of a session's content is on disk.

**The promise, first version.** Nothing Atlas hands a session lets it drive, read or approve another
session. It rests on there being no channel between sessions at all: a session is handed the notice
socket's path and its own token, which can move its own row's light. Not covered, and written in the
exception: what one macOS account lets any program do (4.3), including reading another session's
token from the process table and falsifying its light.

**What stays true of hosted sessions.** They read no conversation: no transcript or session file is
opened for them; the helper reads no payload; terminal bytes are carried and drawn, held in memory
to redraw them, read only as terminal control sequences, and never logged, stored, signalled, put in
a fact sheet or sent. Hosted sessions write no settings file. Nothing leaves the machine: no network
connection and no listening port (a gate). The agent's own traffic to its provider is the agent's,
outside Atlas's audit log, as `local-first.md` says for protocol agents.

Two sentences the exception must carry so that it does not claim too much:

- *About Atlas as a whole.* "No transcript or session file is opened" is true of hosted sessions.
  Atlas elsewhere does read named fields from session files of any agent in a listed worktree (the
  fifth and tenth exceptions); neither reads conversation text.
- *About macOS.* A program started by Atlas is charged to Atlas for privacy access: a folder the
  person allowed Atlas opens for the agent without a new prompt, and a folder they refused Atlas
  fails for the agent. A prompt it causes names Atlas.

**The Work status spec's non-goals that change** (`2026-11-21-work-status-destination.md`):
"starting an agent" is reversed for an existing worktree on the person's press; "typing to an agent,
answering it" is reversed for hosted sessions (Atlas carries keystrokes and composes none); "sending
a message into a running session" is narrowed (the terminal carries what the person types; still no
way into a session Atlas did not start); "the tool or command an agent asks approval for" stays
hidden.

**A new written exception, `hosted-agent-terminal`** (the thirteenth; its section and marker are
written in the spec's own pull request, before any code, 5.9):

| | |
|---|---|
| Run | the program the existing lookup resolves for the fixed name `claude` on the captured shell's `PATH`, by absolute path with an argument array; and the person's shell from the account record, once per app run and again on the person's press to read it again, in the home folder, with one constant command called by absolute path that prints its environment. The `verify` channel runs only the stand-in agent, from one fixed place in the build tree |
| When | only on the person's press in Workshop, with the terminals switch on. Rust cannot tell a press from a script in the page; the guard is the content policy that runs only the bundle's own script (`tests/contract/security/web-csp-parity.contract.test.ts`) |
| Where | a worktree Git lists for a granted repository; never a folder from the page |
| Not sandboxed | the person's own tool needs the network and the files, as in their own terminal; macOS charges its file access to Atlas: a folder allowed to Atlas opens for it without a prompt |
| Passed to the agent | answers to its terminal queries, made only of Atlas's fixed values and never more than 64 KiB waiting; the captured environment; `TERM`, `COLORTERM` and `TERM_PROGRAM`; two variables of Atlas's (notice socket path, session token); hook entries for this session on its command line. The agent also inherits Atlas's raised limit on open files in place of the shell's own |
| Read from the agent | one word per hook event; nothing from a hook's payload. The fifth exception's session-file reads skip every session whose root is a hosted session's root |
| Carried | its terminal bytes: drawn, held in memory, read only as terminal control sequences. Typed input is parsed only to tell Enter, a digit, a lone Escape and Ctrl+C from other bytes |
| Read from the Mac | at spawn, the root's pid and start time; at End, one listing of the session's programs (7.7): pid, parent, group, terminal, owner, start time |
| Signal | at End, at Atlas's Quit, on the exit path of Dock Quit, logout and a Mac restart, and before an update's restart: the PTY closed, then `SIGTERM` to each listed program after the check below |
| Kept | the notice socket file; in `<app data>/settings.json` the switch and the two notification settings; one line per live session (place, tool, start time), always under app data |
| Said on screen | before a start: it ends when Atlas quits. Before Atlas's own Quit with agents alive: how many will end. After End, always: programs an agent detached earlier may still be running and Atlas cannot see them |
| Never | `SIGKILL`, `SIGSTOP`; a signal to pid 1 or less, to Atlas or its ancestors, to another user's process, or to a pid whose start time, owner or parent changed; a listing by process group once the root has been collected; a program outside a session Atlas started; a settings, transcript or session file opened or written; a captured environment value in the page, a log or a file; a clipboard read answered; a listening port; the network |
| Platforms | macOS |
| Gate | no planted marker leaves the terminal road; no listening port; the tool's settings file byte-identical before and after; a wrong token moves nothing; a variable planted in the app's environment is absent from the agent; a stranger holding an exited root's number is not signalled; a planted session file of a hosted stand-in is never opened; a `file:`, custom-scheme or `javascript:` link opens nothing |

One amendment to an existing exception: the third (agent processes) returns one new field, so a
process that is, or sits under, a hosted session carries that session's id and Workshop draws the
agent once.

Also changed: `Info.plist` usage strings. A prompt caused by a program in a terminal names the app,
and today the strings promise only "the markdown ontology vault folder you choose".

**The test harness.** The `verify` channel starts only the stand-in agent. It finds that program at
one fixed place beside its own executable inside the build tree, a place that does not exist in an
installed bundle; no path is taken from the environment or from an argument. Otherwise any program
could make the installed app run a file of its choosing with the app's privacy access.

### 7.9 The next step: agents survive quit

Built after the first version has been used. Its record is separate (section 14).

**What moves.** The terminal holder's code is linked into a small separate program,
`terminal-keeper`, bundled the way the tool server is. `KeeperLink` gains a second implementation
that speaks over a Unix socket; the message types move out of `hosted-sessions` into the crate
`keeper-protocol`, with the wire of 5.11. The notice socket moves to the keeper. Nothing above the
port changes: the same commands, fact sheets and widgets, and one suite of tests runs against both
implementations.

**Why a separate program.** A process that holds a terminal takes its program with it when it dies
(PRIOR E3), and the app restarts at every update and crash.

**The promise then also has to hold against the channel.** In the owner's words: for release-signed
builds, nothing Atlas hands a session lets it drive, read or approve another session; not covered: a
keychain prompt the person approves for another program, and what one macOS account lets any program
do.

1. **Two sockets.** The notice socket takes words. The app socket takes everything else. Only the
   notice socket's path enters a session's environment. The app socket's path is not secret (the
   folder can be listed), so the path is not what protects it.
2. **A secret the session cannot get.** When the app starts a keeper it makes 32 random bytes,
   stores them as a keychain item, and writes them to the keeper's standard input, which it then
   closes. Never an argument, an environment variable or a file. A keychain item can be read without
   a prompt only by the program that created it (PRIOR E8). A new keeper gets a new secret.
3. **Proof without sending the secret.** Each side sends a fresh random number and a keyed hash over
   both, every value of fixed length. A fake peer learns nothing reusable (PRIOR E7).
4. **Every frame locked.** One key per direction, an authenticated cipher and a counter, from `ring`
   (already in the lock file). A program in the middle saw no readable text, its altered frame was
   refused and its own frame was never obeyed (PRIOR E7). The attack that passed a check by
   executable identity 10 of 10 times was granted nothing, 0 of 10; a review tried to replace the
   mechanism with something lighter and could not.

**Channels.** `release` only when the running program is signed with the release identity; every
other build is `dev`; `verify` is any build the test harness runs.

| Channel | Secret | Keeper lives | May start |
|---|---|---|---|
| `release` | keychain | beyond the app | the person's agent tools |
| `dev` | memory only (an ad-hoc build is refused its own keychain item after a rebuild, PRIOR E8); the keychain by one opt-in variable | until the app's connection closes | the person's agent tools |
| `verify` | memory only | until the harness's connection closes | the stand-in agent only |

Inside the locked channel the keeper states its channel and the app refuses a different one.

**Lifecycle.**

- *Start:* always after the person's press, never by itself, so a keeper that dies at start cannot
  loop. Its output goes to its own log, never to a pipe the app holds.
- *Greeting:* after the proof each side sends its protocol number, channel and build; the keeper
  then sends every session with its status, so a late app misses nothing.
- *App quits or crashes:* the keeper and its sessions keep running. *App returns:* it reads the
  secret from the keychain, proves itself, takes the session list, and the page re-attaches from the
  model. Workshop says how many agents ran while Atlas was closed. The file of 7.7 and its "Ended
  when Atlas stopped" rows are no longer needed and are removed.
- *Idle:* with no session and no app for a stated time the keeper exits. No daemon stays.
- *Keeper crash:* the terminals close; the app sees the socket close and shows the sessions as lost.
  The keeper never restarts by itself.
- *Liveness:* the keeper's "I am alive" answer rides the same queue as keystrokes, so a keeper that
  answers control messages while a session's input is stuck is seen as stuck.

**The lock.** The keeper takes a kernel record lock on its lock file, once, before it binds, and
opens that file once. Socket files belong to the lock holder: bound under a shorter temporary name
and renamed into place while the lock is held, deleted only while it is held. Whether a keeper is
alive is proven by connecting and the proof, never by a file being there. The app never takes the
lock.

**Quit and "End all agents".**

- The first version's quit question ("3 agents will end. Quit Atlas?") changes its wording and its
  choices: keep the agents running, or end them. It is asked the first time; where no question can
  be asked (Dock Quit, logout) the remembered answer applies, and agents keep running if there is
  none.
- "End all agents" is one action in Workshop and in settings, and it must work exactly when the
  channel does not. With a working channel it sends the stop message. Without one it sends `SIGTERM`
  to the process the kernel names as the holder of the lock, and only if that pid is greater than 1,
  is not Atlas, belongs to the person, and its executable is the bundled keeper. (A lock taken the
  common way names pid -1, and signalling that would end every program the person runs.) No pid is
  ever read from a file.

**Update.** The updater replaces the bundle; the running keeper keeps its loaded program and its
sessions. An empty keeper of an older build is stopped and replaced. A busy keeper on a protocol the
app can no longer speak: Workshop says that N agents run on an older Atlas and offers "End all
agents". The start plan and word table travel with each start, so an old keeper starts and folds new
sessions the new way (5.10). **No keeper is ever unseen** (problem 1.18): an older keeper's every
session has a row, the older keeper exits when its last session ends, and at most one older keeper
may be alive beside the current one; a third build's update ends the oldest after the same quit
question. Users of a tool whose holders outlive updates report hidden agents and large amounts of
swap (REPORTED); the walk on two betas counts the keepers alive after each update.

**A known hazard, to settle on two ordinary betas** (no new signing workflow). macOS charges a
child's privacy access to the app at the path it was started from; a keeper that first touches a
protected folder while an update replaces that path may be denied, and the denial may stay. The walk
on two release-signed builds covers: quit, kill, update, re-attach, first touch of a protected
folder, and that a rebuilt release keeps its keychain item without a prompt. If it fails, the keeper
is started another way and reads the secret from the keychain itself; that changes the hand-off and
goes back to the owner.

### 7.10 Later, each with its own record

- **Changes on one worktree, with ids.** Consent mints a `RepositoryId` for each granted source root
  and keeps it beside the grant; `Grants` resolves a repository and one of its worktrees to a
  folder; the Changes route gains typed search parameters and can read a worktree outside the
  granted folder by the rule Workshop already has; "Open in Changes" then opens on that worktree
  with no second choice. It rides with C1, which makes one repository choice serve both screens.
- **A new worktree on a press** (`git worktree add` through the hardened runner, after a dialog that
  names the folder and branch; a new exception). Removing a worktree is already the ninth exception,
  specified and not built; the *Remove a worktree* composition cites it.
- **The Codex adapter**: an adapter module, its table, its copy (3.5).
- **Force end** (`SIGKILL` after the same checks), when a program is seen to outlive the closing
  terminal and `SIGTERM`.
- **Answering from the row**: the helper would read one payload for one event; a request too long to
  show safely is not shown ("open the terminal"); no "always allow"; an answer from the row is sent
  only while the model still shows that dialog.
- **An agent may ask for a session.** Forty sessions are forty presses (problem 1.13). The structure
  would carry it as a new door that can only add an item to *Needs you*, which the person approves
  by a press. No core piece changes.
- **A diff beside the terminal**: a second pane on the paged-read and document roads.
- **Outside sessions through the same helper** (the Work status spec's slice 9): it reuses the
  helper and its words.

### 7.11 Evidence, and what is still unproven

| Experiment | What it showed |
|---|---|
| E1 | one `git` process costs at least 8 ms; `git status` here 50 ms |
| E2 | hooks passed on the command line fire in a real terminal session; a new folder shows the trust dialog with "No, exit" preselected |
| E3, E3b | a holder that dies takes its terminal's program; a child in its own session survives its parent; the model's cost; which queries the model answers by itself |
| E4 | the helper costs 3.5 ms as an agent runs it; the socket path limit; hook volume in real sessions |
| E5 | the type generator's two frictions (64-bit integers, skipped fields) |
| E6 | a call costs 0.135 ms; a channel carries 17.8 MiB a second at 1 KiB frames and 252 at 16 KiB |
| E7 | proof by secret and locked frames: the recorded attack is granted nothing |
| E8 | a keychain item is readable without a prompt only by its creator; an ad-hoc rebuild is refused its own item |
| E9 | the word can be an argument; `/clear` fires end then start; the start-up queries |
| E10 | the page terminal answers 0 of 9 queries with hooks on its parser, typing untouched |
| E11 | environment capture: login and interactive finds the tools; no app variable leaks |
| E12, E16 | what closing a PTY and signalling by parent, group and terminal each reach; the end rule ends five of six; no program outlived the closing terminal and `SIGTERM` |
| E13 | the board's fact sheet at 50 worktrees and 30 sessions: 26 KiB |
| E14 | what one account lets any program do to another terminal |
| E15 | one real turn: an approval is evented; a "yes" is followed by tool-finished; **a denial is followed by nothing** |
| E17 | the second paid turn failed before it began: a new folder, the trust dialog, Enter on "No, exit". Zero hook events fire before trust is given. Nothing spent |
| **E18** | **the third paid turn, run once on 2026-12-01 in the folder already trusted; trust was checked in the tool's settings and on screen before any key.** Keys sent: the prompt and its Enter, "1" into the approval, "1" into the question; ended by `SIGTERM`. 23 hook events recorded with the account name removed. Events inside a helper carry its id and type. The main reply's finish fired while the helper ran with an approval open. A helper's result is handed back as a submitted prompt. The question tool arrives as an approval request naming that tool, and "1" answered it at once. The permission notice came 6.0 s after each request. A finish for a helper that never started followed each finished reply. |
| E19 | keeper wire: sizes and costs of JSON, two binary encodings and raw frames (5.11) |
| E20 | 1, 16 and 40 screen models in one process at four history lengths (section 18) |
| E21 | folding one word: 16 ns; the session list at 40 rows: 13.3 KiB; one signal: 66 B |
| E22 | page memory per web terminal with the default renderer (section 18); its WebGL figures are withdrawn |
| E23 | 1, 16 and 40 idle terminals: no measurable CPU; 0.3 MB each |
| **E25** | the status rules of 3.7 written out and run: the paid turn's order gives the eighteen expected headlines; a fresh session, an interrupted agent, a question of three keys, a question dismissed with Escape, a helper whose finish never comes and an automatic denial in either order come out right; over fifteen scripts, adjacent swaps leave three kinds of pair, each listed with its reason; 10 signals for the paid turn's 14 words |
| **E24** | a hard ceiling of 10 MiB a session, by a counting allocator, on 22 fixtures (7.4, section 18): highest steady figure 9.64 MiB |

Still unproven, and what each blocks:

- **The rows still marked "read" in 7.6**: the plan tool, a tool server's input request, the
  failed-reply kinds, the idle notice, the limit notice, every matcher (7.6, "The matchers"), a
  helper run in the foreground, a denial inside a helper. None blocks building, because the table is
  data; each is looked for in the walk on a beta (R2), which costs no extra turn.
- **Whether the permission notice still fires after a quick answer.** If it does, `Approval` from a
  notice shows until the next finished reply or prompt. One line in the walk.
- **Typing in the real WebView.** Blocks the widget; the probe runs first.
- **Whether every new worktree asks for trust again.** Changes how often headline 2 is seen; settled
  by one manual start during the first walk.
- **Whether Dock Quit can be held.** Read in the code as no; one try in the real app in the shell
  slice. If it can, it gets the same question.
- **Page memory in the real WebView.** E22 and a reviewer's probe used headless browsers; the typing
  probe takes the reading in the app's own WebView, after forty show-and-leave cycles, with the
  terminal reused and with it recreated (slice P2).
- **Which of the two word tables ships** (7.6): the one that splits events by matcher, or the
  reserve built only from forms that have run. The first minutes of the walk decide.
- **Survival on signed builds** (7.9). Blocks only the next step.

---

## 8. Bots (goal 2)

Goal 2 needs no new mechanism in the core. It needs two moves that goal 3 wants anyway (the turn
engine, then the clock in Rust) and then one domain's worth of additions. By the owner's decision
(section 14) it starts after the first Workshop screen has been used, one track at a time.

### 8.1 What a bot is, in this structure

| Part | Owner | Form |
|---|---|---|
| The definition: name, job in the person's words, what it may read and write, when it starts, its ceilings | Vault (schema in `vault-document`) | one Markdown file, a format number, no `kind:` (so it is not an ontology node), in the bots folder, one folder deep |
| The person's yes on this computer | Consent | an allowance entry in app data, **keyed by the vault's id, the file's path in the vault and a hash of the whole definition, and carrying a keyed hash under a key held in the keychain, over a generation number that the keychain item also holds** |
| The counters ceilings use (runs today, bots on at once) | Consent | beside the allowance, under the same keyed hash. The ledger in the vault is the record, not the counter |
| When it is due, the claim | Standing work | derived from the file, the ledger and the clock |
| The run | Conversations | a turn under a mandate |
| The result | Library | a draft page in the bot's own drafts folder, `status: draft` in frontmatter |
| The record | Record | one line per run in the existing ledger, with a run key shared by the two other logs |

**Why the keyed hash** (problem 2.10). A hosted agent, or any program of the person, can write a bot
file and can write any file under app data. An allowance that is a plain entry would let planted
text in something a hosted agent reads create a bot, allow it, and gain an unattended run whose
connector secrets Rust resolves from the keychain: something the person's terminal would not have
given it. With the keyed hash, an entry another program wrote fails the check and the bot shows as
"new on this computer". The path is in the key so that a copy of an allowed file under another name
is not allowed and has no fresh ceilings. The counters are under the same hash so that deleting
ledger lines buys nothing.

**Why the generation number.** The keyed hash stops a forged entry, not an old one put back: a
program could keep a copy of the allowance file from before the person withdrew a bot, or of this
morning's counters, and restore it; both would verify. So every write of the file raises a number
that is stored in two places, inside the signed data and in the keychain item beside the key. A file
whose number is lower than the keychain's is refused as a whole, and its bots show as "new on this
computer".

**What no agent can do is make a bot run.** It can write the file; the file is inert. So:

- the tool server refuses writes under the bots folder, as a reservation of the kind `human_decides`
  is, so an agent inside a turn does not create bots by accident or by instruction;
- bot discovery is one folder deep and never looks inside a drafts folder;
- the proof is a behaviour test (a bot file and an allowance entry written by another program run
  nothing), not the absence of a link between crates.

Two choices differ from the bot notes:

- **The run is carried by Rust, not by the page.** Per-bot limits and a record that can be trusted
  cannot rest on a React hook (problems 2.2, 2.4).
- **"When it starts" is in the bot's file** (default; the bot spec decides). One page tells the
  whole story, sharing by Git carries the schedule, and a pulled change to "when" makes the
  allowance stale like any other edit. There is still one clock: `standing-work` reads triggers from
  bot files and from the existing store of built-in rounds into one list, with one trigger type for
  several starts (a press, the clock; later a change in the vault).

### 8.2 One run, step by step

```
due ─► claimed ─► checked ─► started ─► turn ─► settled ─► ended
         │           │                             │          └ produced a draft | nothing to report |
         │           └ refused: needs allowance |  │            needs you | failed | cut off
         │             over a ceiling | busy       └ drafts read back and judged
         └ a claim names the job and its due time, so one due time cannot run twice
```

1. **Due.** A pure function of the triggers, the ledger and the clock. A missed start catches up
   once; older ones are skipped; a sleep is a recorded gap (kept from decision `0e82da66`).
2. **Claimed.** A ledger line with the job, the due time and what started it, written before
   anything is sent.
3. **Checked.** The allowance file's generation must be the keychain's current one, the entry's
   keyed hash must verify, and its definition hash must match the file now, not when the app opened.
   A ceiling that is reached refuses the run and says which; nothing is shortened or rounded.
   Ceilings count runs a day, minutes a run, and **tokens a run and a day** (money where the runner
   can count it; problem 2.12). A run that reaches a token ceiling mid-turn ends as "cut off" and
   says which. Every closing line records what the run used. A bot with no run due makes no model
   call: the clock is one timer for the next due time, never a heartbeat that asks a model. How many
   runs may be alive at once is a number the bot spec states with its reason (problem 2.13); a run
   that waits says so on the bot's page.
4. **Started.** Standing work builds the mandate and asks Conversations through `TurnRunner`. Atlas
   wraps the person's text with its own fixed rules on every run.
5. **Turn.** The tool server starts in the mode the file allows; every request outside the mandate
   is refused, named and recorded. No card is left waiting on an empty room.
6. **Settled.** Pages the turn wrote are read back and judged by the Library's rule (a draft, inside
   the bot's drafts folder, no `kind:`), as rounds do today (decision `5e2f4838`).
7. **Ended.** One closing line. After a fixed number of failures in a row the job pauses itself and
   says so once.

### 8.3 What must already be true, and what it adds

| Needs first | Where |
|---|---|
| Turns run and are judged in Rust, one engine | B0 |
| The clock, the ledger writer and allowances are in Rust | B1 |
| A decision record and a spec: a new vault contract and "what an agent may write or approve" are one-way changes | before B2 |

| Adds | Where |
|---|---|
| a schema and its validation; the bots-folder reservation in the tool server | `vault-document`, `mcp-server` |
| two topics (`StandingWork`, `Runs`), four or five commands, each an entry | `standing-work`, the table |
| an entity, three features (allow, run now, review a draft), widgets on Automations and in Library | the page |
| one optional key in three logs | Record |
| **nothing** in the table's machinery, the fan-out, the stores, the terminals or the tool server's tools | |

Not part of goal 2: a hosted terminal. A bot's run is a turn; it shows in Automations and in *Long
work*, not as a Workshop row.

---

## 9. Testing and enforcement

A structure that agents build must be kept by checks, not by memory. Each check arrives with the
slice that first needs it, with a planted failing case (`/gate-probe`). The resource budgets and
their checks are in section 18.

### 9.1 Does not compile, or does not lint

| Rule | How |
|---|---|
| A signal has no content | topics are declared only through the `topics!` macro, which asserts each field's type; a compile-fail test holds a text field |
| A handler's name and types come from its entry | the `command!` macro compares the two names at compile time; a compile-fail test holds a handler built from the wrong entry |
| A rule or service crate names no file and no process entry point | the lint family: the crate carries the family's `clippy.toml`, and `family_boundary.rs` holds the copies equal and proves each line can fail. The four owners (`confined-files`, `hardened-git`, `vault-index`, `agent-undo`) are the only crates exempt; the vocabulary crates of the foundation kind carry the lint file too |
| A call or a fake from the page has the right types | `call`, `open` and `fakeCommand` are typed from the generated table; two files of wrong lines must fail |

### 9.2 Checks over structure

| Check | Fails when | First needed by |
|---|---|---|
| Generated files are current | the Rust types or entries and `src/shared/contract/` differ | the contract seed |
| A normal build links no type generator | `cargo tree -e normal` for the app shows `ts-rs` | the contract seed |
| Every command is named or is legacy | a name in `generate_handler!` is neither an entry nor on the committed legacy list; or the list grew | the contract seed |
| An exception an entry names exists, and the reverse | a slug has no marker in `surface-exceptions.md`; or a marker is named by no entry | `session_begin` |
| Who may depend on whom: **an extension of `family_boundary.rs`**, reading each crate's kind and domain from its manifest | a crate states no kind; a rule or service crate has `tauri` in its closure; a service crate depends on a service crate; a rule-to-rule edge is not on the frozen list; any crate but the app (and later the keeper) depends on `session-terminals`; `notice-helper` depends on anything but the standard library; `mcp-server`'s closure holds `hosted-sessions`, `turn-engine`, `standing-work`, `atlas-contract` or the consent module; later, the keeper's closure holds `turn-engine`, `standing-work` or `tauri` | the structure's documents (P4), then each crate's slice |
| The register of crates and routes is generated | the table in `docs/ARCHITECTURE.md` differs from what `cargo metadata` and the route files give | the structure's documents (P4) |
| Compositions and `core/` stay free of the window | a file under `src-tauri/src/compositions/` or `core/` names `tauri` | the contract seed |
| No listening port | the app (later also the keeper) holds one: the test lists the process's own sockets and fails on a planted listener | the shell slice of hosted sessions |
| Planted markers stay on their road | a marker printed in a terminal, placed in a captured environment, in a note or in a hook's input, is found in a signal, a fact sheet, a log or a file under app data | the shell slice of hosted sessions; B0 |
| A format from the future is safe | a bot file or a ledger line with an unknown field or a higher format number is run, rewritten or dropped | B2, B3 |
| Released frames still read | the candidate cannot read a committed frame of a released protocol number, on either socket | the keeper |
| One suite for every implementation | a terminal adapter fails the stand-in agent's suite; an implementation of `KeeperLink` fails the port's suite; a turn runner fails the mandate suite (what reaches the agent, what is refused, what is recorded) | the first adapter; the keeper; B0 |

### 9.3 Counts that may only fall

Each starts in the slice that **first lowers it**; a count nobody has moved is not a gate. Baselines
are today's and are re-counted on `main` by that slice.

| Count | Today | First lowered by |
|---|---|---|
| Commands on the legacy list (no entry in the table of names) | 174 | the first family typed in place |
| Types declared by hand in `tauri-*.ts` bridges | 148 | the same |
| `invoke(` call sites outside `core-link` | 185 | the same |
| Test files that name a command outside the typed fake helper | counted by that slice (PRIOR a reviewer's count: 75 specs and 34 unit tests) | the same: its fakes move to the helper |
| Sites that pass raw error text without a code | about 150 to 200 (two counting methods; the slice fixes one) | the same |
| Path parameters from the page | 149 in 112 commands; 150 after `session_begin` (7.3) | C1 |
| Files that run `git status` outside the Repository's owner; that run `git worktree list` | 4; 1 | C1 |
| `listen(` sites outside `core-link` | 8 | C3 |
| `setInterval` sites that ask for facts | 19 | C1 (Workshop's five), B1 (the runner's tick); no new folder may add one from the page link on |
| Files using `useSyncExternalStore` outside the primitives | 71 | C3 (the vault's three listeners), then C1 |
| Places where the shell imports a view or a feature in order to relay for it | 2 (`AppShell.tsx:55`, `automations-workspace/index.tsx:4`); the other five imports of a view's index are a workspace mounting its own page and stay | B1 |
| One-off mailboxes between screens | 6 pairs and one retry loop; the first version adds one remembered value written from a second screen (6.5), which leaves with C1 | C2 |
| Files under an app-crate domain folder that name `tauri` | `git` 16 of 45, `vault` 11 of 39, `library` 8 of 24, `llm` 8 of 61, `acp` 3 of 36, `work_status` 1 of 26 | whichever family moves first |
| Files in `src/` that decide a permission | 11 under `acp-session/model/permissions/`, plus `round-scope.ts`, `judge-page-write.ts` | B0, B1 |

### 9.4 Gates by count, never by time

Examples: one changed row among forty redraws one row; one signal causes one refetch; a signal
during a fetch causes exactly one more; 10,000 one-byte writes arrive in order; a word reaches the
row's headline with no clock advanced in the test; attach at every byte offset ends in the same
screen; after two reloads there is one sink per window. Timed behaviour is tested with a clock the
test owns.

### 9.5 What is deliberately not added

No register of invariants as a file of its own: Atlas's invariants live as falsifiers in decision
records and as tests. The one new list is the register of crates and routes, and it is generated,
not written.

---

## 10. How the structure meets change over two to three years

The problem definition's table, row by row.

| Change | Holds because | What it would touch |
|---|---|---|
| A third and fourth agent tool; a tool changes its hooks | the start plan and word table are an adapter's data (7.6); the engine and the keeper fold whatever table they are given | one adapter module, its copy, its exception text (3.5) |
| More panes in Workshop | content has its own roads: a byte stream per terminal, a document read per file, a paged read for a diff or a log (5.6) | widgets and entries; no signal changes |
| Two repositories; later two windows | no "current repository" exists in Rust: every command names its repository (by a path proved again in step 1, by an id after C1), and the open folder is already keyed by window. The session list is one sheet for all repositories | C1 gives topics a key when the board joins; a second window is asked for by its own decision |
| Bots; later other standing work | one clock, one judge, one ledger; a kind of job is a schema and a mandate builder (3.5) | `vault-document`, `standing-work` |
| Optional Layer 2 | 3.9, promise by promise | one more service crate; nothing built now |
| Windows and Linux terminals | terminals sit behind `KeeperLink` and `session-terminals`; ConPTY, a named pipe and another secret store are a second implementation | `session-terminals`, the keeper's transport |
| App, keeper and helper from different versions | 5.10: the notice frame never changes; the word table travels; committed frames for both sockets | nothing at the time of a normal update |

---

## 11. Order of work

The [slice plan](./2026-12-01-atlas-core-slices.md) is the plan. Its shape, one track at a time as
the owner asked, starting from `main`:

1. **Paper:** the Workshop terminals spec with record 1 and the exception's text; the structure's
   record and its sections in `docs/ARCHITECTURE.md` and `AGENTS.md`; a compiled design note for the
   contract seed; the typing probe, with the owner typing; **rendered screens of the panel in every
   state, shown to the owner and approved before the panel is built**.
2. **A terminal in Workshop** (the first thing the owner can see and use): the contract seed, the
   status types, the terminal crate, the session service, the shell with the terminal holder and
   the quit question, the page link, the widget, the panel.
3. **Rows that say why:** the fold, the helper and notice socket, headlines, forty sessions.
4. **Onto a beta:** packaging, the walk.
5. **Agents survive quit:** the keeper, on two betas.
6. **Conversations in Rust, then standing work, then bots.**
7. **Riders**, each with a screen that changes anyway: the Repository rewrite, the lease and Changes
   on one worktree; screen requests; the vault joining signals; families typed in place.

Three things from the [in-flight spec](./2026-11-29-app-logic-in-rust.md) are touched, each handed
to its lead: the generated file moves (a rename, with its importers and its export path); its slice
3 builds the stream on the contract seed; its slice 5 becomes a runner of the one turn engine.

---

## 12. Rejected, and what would change the answer

| Alternative | Why not | Would change if |
|---|---|---|
| A second typed surface beside the open folder's | recreates problem 3.4 | never |
| Two generic entries that every command goes through, or any registry or RPC framework in front of Tauri commands (5.11) | breaks the end-to-end fakes of 75 specs, rewrites handlers that take the window, needs a second form for raw bodies; typed Tauri commands solve every measured problem | a second program must call the table |
| An `atlas-core` crate now | one service has no join; the least typical domain would freeze it | two programs need one composition |
| "No domain crate depends on another" | false today (eleven rule-to-rule edges) and not the rule that matters | never; the rule is on service crates |
| A nine-value effect label on every command | a wrong label compiles (PRIOR a reviewer's probe), and 176 labels written by hand go stale; only the exception slug has a check | never as a guard; the lint family and ports are the guard |
| A protocol crate for the keeper in step 1 | types for a wire that does not exist, with one in-process caller | (it is cut out of `hosted-sessions` when the wire is built, S1) |
| A second sheet and topic for a session's activity | forty rows are 13 KiB, and a word that changes no headline publishes nothing | the board of fifty worktrees fails its own count test (C1) |
| Joining signals inside a time interval in the fan-out | nothing to space: 3 to 32 words a second, 16 ns each, and the store already joins what arrives during a fetch | a count test fails |
| Force end with `SIGKILL` in the first version | no program in E12 or E16 outlived the closing terminal and `SIGTERM`; it widens what the record must excuse | such a program is seen |
| Ids for repositories and worktrees, and Changes on one worktree, in step 1 | decided by the owner: one more security slice in the grant registry before anything is visible | (it rides with C1) |
| Listing an ended session's programs by process group | the group's number can belong to a stranger once the root is collected (PRIOR a reviewer's probe) | never |
| No question at Quit in the first version | the first version is where the loss is total; reversed by the owner | (with the keeper the question changes to keep or end) |
| Keeping a web terminal alive for every session; the WebGL renderer | about 350 MB of page memory for forty; twice the memory and a graphics context each (E22) | a second pane is wanted: then two, by a decision |
| A native terminal view | section 18.3 | the typing probe fails, or the page budgets cannot be met |
| "A parked terminal is disposed" | measured in the page's process and in a WebKit build, disposing and recreating is the expensive way (406 MB against 245) | the reading in the app's own WebView says otherwise |
| "1,000 lines" as the memory bound | lines were capped and bytes were not: 140 MB to 620 MB for the same forty sessions | never; the ceiling is in bytes |
| A scoped counting allocator as the session's meter | exact, but memory handed to another thread and freed there makes the count drift upward, and a drifting meter cuts history for no reason | a meter is wanted for something whose size cannot be computed |
| Refusing synchronized updates | the parser handles them before the model sees anything, and agent interfaces rely on them to draw without flicker | never; they are bounded instead |
| Keeping hosted agents alive with no window in the first version | the person could not see or end them, and the start dialog says they end when Atlas quits | the keeper (step 4), where it is the point |
| Fish in the first terminal slice | one shell the owner uses and one more; a test that cannot fail where fish is not installed | a person asks |
| Sequence numbers for ordered calls, applied in Rust | a gap needs a timed rule, which the repository forbids; the page's promise chain already does the job | calls ever come from two pages |
| Failure codes with no detail | person A is promised the exact log line; today's convention carries it | never |
| The keeper before the first screen | three security slices for a property the first version does not offer | (it is the next step) |
| A caller list on every command; capability lists between page and app | one caller; one bundle | the page ever ships apart from the app |
| A general event bus that carries content, or a log with replay | breaks principle 4; replay is where rejoining goes wrong | never for content |
| A store or cache library on the page | staleness here is by revision from a local core, not by time; no retries, no timers. Dissent: writing and owning the store is real work | the store grows past what one file can hold |
| `tauri-specta` or `specta` | a release candidate that refuses 64-bit integers (PRIOR E5) | a stable release |
| A second turn engine for the API-key agent | two judges (section 14) | never |
| Leaving conversations in the page and adding a Rust guard | two copies of one judge, and a run still dies with the page | never |
| Bots as hosted terminal sessions, or a clock inside the keeper | a start is "only on the person's press"; words are too coarse for limits and a record; the keeper would become a scheduler | the owner decides runs may outlive the window; even then the app process stays, not the keeper |
| A plain allowance file | any program of the person can write it (problem 2.10) | never |
| Moving every app-crate folder into crates now | 86,462 lines and a freeze; typed in place solves the measured problems | a family is rewritten for its own reasons |
| A local database for app state | a second canonical store | never for the answer |
| A terminal multiplexer as the keeper | every pane could drive every other through its own commands, which breaks the session promise | never under the promise as worded |
| Several keepers side by side by protocol version | routing, retire-when-empty and read-only states | sessions must survive a protocol break |
| A register file of every invariant | upkeep | the decision records stop being enough |
| An agent that can start sessions or bots through a tool | a planted instruction would gain it | a new door that only adds a request the person approves |

---

## 13. Risks

1. **Part of the Claude Code word table still rests on reading.** The paid turn (E18) proved the
   rows the screen shows most often (approval, question, reply finished, a helper, the notice) and
   changed five of them. *Answer for the rest:* the table is data; the engine is tested on the
   stand-in agent's scripts and on E18's trace; the remaining rows are looked for in the walk on a
   beta.
2. **Every new worktree may open with a trust dialog whose default is "exit".** *Answer:* headline 2
   from the first moment; focus never sends a key; one manual check in the walk. If it is as feared,
   the start dialog says so in one sentence.
3. **Memory.** *Answer:* a hard ceiling, measured (section 18): at most 10 MiB a session and 410 MiB
   for forty by the allocator, typically 200 MiB (140 MB resident); the page keeps one terminal and
   reuses it. Both are count checks. What Atlas cannot bound is the agents themselves, at about 0.9
   GB each; the panel shows the Mac's free memory.
4. **Losing agents is felt as a defect.** There are six ways to lose them (7.7). *Answer:* Atlas's
   own Quit asks, and so does closing the last window; the update offer names the count; a row says
   "Ended when Atlas stopped" after a crash or a rebuild; the start dialog says the rest; the next
   step removes the loss.
5. **Typing Korean in a web terminal.** A tool built on the same web terminal library keeps
   receiving Korean input bugs (REPORTED, problem 1.9). *Answer:* the probe runs first, with the
   owner typing; if it fails, the widget changes shape (section 18.3 names the alternative) before
   terminal code is written.
6. **The contract seed is designed with three users in mind and built by one.** *Answer:* a compiled
   design note first; it builds only what its first entries use; the in-flight spec's stream is its
   second user before shapes harden.
7. **The parked Workshop redesign touches files this plan also touches.** It is parked on a local
   branch, fourteen files. On `main`, step 1 edits four of the same files: `WorkStatusPage.tsx` (the
   panel is mounted), `SessionBoard.tsx` and `session-board.ts` (the mark on a process that is a
   hosted session), and `tests/e2e/work-status-bridge.ts` (the fake gains one field); the documents
   touch `docs/features/work-status.md`. *Answer:* the panel's copy gets its own message files, so
   `workStatus.json` is not touched; each of those edits is one small block; if the parked branch is
   taken up again it is rebased over them.
8. **The turn-engine move is the hardest slice with the least visible reward.** *Answer:* goldens
   captured from the page client first; a switch that keeps the page client for one release; split
   into five slices.
9. **Too many checks for one maintainer.** *Answer:* each arrives with the slice that first needs
   it; none ahead; section 12 lists the checks that were cut.
10. **Resemblance in screens.** The risk is in what is drawn, not in this structure. *Answer:* the
    panel is drawn first as rendered screens the owner approves, built only from Atlas's existing
    primitives and tokens; the same for the bot page.
11. **Scope.** "An IDE" and "bots" both grow without end. *Answer:* the non-goals; each further step
    is a door or a domain addition with its own record (7.10).
12. **Name debt.** `vault-session`, `acp-session`, `work-run`, `library-round` keep old words until
    their slices rewrite them; no rename rides alone.
13. **The development app restarts under the owner.** A merge into the checkout, or a hosted agent
    editing Rust there, ends every hosted agent (7.7). *Answer:* said in the start dialog of a
    development build; rows say what happened; until the first beta, hosted agents work in other
    worktrees than the one the development app watches.

---

## 14. Decisions: taken, needed, and still open

**Taken by the owner on 2026-12-01** and applied here:

- the light first version, and survival as the next step on two betas (7.1, 7.9);
- conversations after the first screen, as one engine (3.8); one track at a time;
- record 1's "learned from" wording (section 15);
- the earlier Workshop redesign is parked on a branch that is not for `main`; work starts from
  `main`;
- "Open in Changes" opens Changes for the repository and the row names the branch; ids and a
  worktree view come later (6.5, 7.10);
- Atlas's own Quit asks once when hosted agents are alive (7.7);
- the paid turn, once more: run (E18, 7.11).

**Left to the lead by the owner, and decided:**

- **memory has a hard ceiling**: 10 MiB a session's terminal, 410 MiB for forty, by the allocator;
  history is cut early at the ceiling (7.4, budget 3);
- **"Needs you" stays.** It is ordinary English, and every alternative weighed also occurs in the
  studied checkouts ("Waiting for you" 29 / 77, "Your turn" 32 / 0). It has been Atlas's wording in
  a code comment since `5823523986` (2026-09-12) and in the Work status spec's title since
  `3c4a233df4` (2026-11-22), both before either project of section 15 was studied; it first ships
  as a label in the Workshop terminals change, and it also occurs in one studied project. Record 1
  says so. The other strings that matched were renamed (section 15);
- **closing the last window with a hosted agent alive is a Quit** and asks the same question; End
  waits at most two seconds after its signal (7.7);
- **one line per live session stays on disk**, with local-first promise 3 amended in the same pull
  request and the four ways a line leaves written down (7.7);
- **the in-flight spec's slice 6 waits** for step 1;
- **survival or conversations next** is decided after the walk on a beta, with two numbers: how
  often agents were lost, and how often a row's headline was wrong. If the second is the larger
  annoyance, the word table comes before either;
- the three entries of the list of allowed differences, and the reserve word table (3.7, 7.6);
- Escape and Ctrl+C remove every open dialog reason; the idle notice is the way back for a helper
  count that a lost word left standing, and the window before that notice is the list's third entry.

**Decided here by default**: the allowance carries a keyed hash and a generation number under a
keychain-held key; existing commands are typed where they are, with no dispatcher (5.11); the word
table travels in the start plan; the contract seed lands before the in-flight spec's slice 3; names
as in section 0; 1,000 lines of history and one web terminal on screen at a time (section 18); no
`SIGKILL` in the first version; the environment captured once in an app run; frames to the page of
up to 16 KiB (7.4).

**Records and specs this needs**, each merged before the first slice it governs:

| # | Record | With | Before |
|---|---|---|---|
| 1 | Workshop hosts the person's agent tools in terminals: the reversed non-goals, the `hosted-agent-terminal` exception with its section and marker, consent, the quit question (Quit and the last window's close), "ends when Atlas quits", the provenance of "Needs you", the end rule and what it goes beyond in `ed30a160`, the one line per live session added to local-first promise 3, macOS only, the amendment to the third exception, and the learned-from statement | the Workshop terminals spec, the panel's approved screens | any code of step 1 |
| 2 | The structure: three kinds of crate, the domain map, growing the contract from the open folder, typed where it is and no dispatcher | sections in `docs/ARCHITECTURE.md` and `AGENTS.md`; the generated register | the contract seed and the first new crate |
| 3 | Agents survive quit: the keeper, the wire, the secret and the promise in the owner's words, quit behaviour, "End all agents", update | its own spec | step 4 |
| 4 | Conversations run in Rust: where an approval is decided, "a yes is for what was shown", one engine; a Revisions entry in the in-flight spec | the turn-engine slices | B0 |
| 5 | The clock runs in Rust: what happens with the window closed and the app alive, measured once and then held | the standing-work slice | B1 |
| 6 | Timers under a lease: the "When" rows of the third, fifth and sixth exceptions; repository ids | the Repository rider | C1 |
| 7 | Bots: a new vault contract, the allowance, drafts | the bot spec | B2 |
| 8 to 11 | A new worktree on a press; answering from the row; an agent may ask for a session; force end | each when wanted | |

**Decided by the lead on 2026-12-01**, on the owner's word that every remaining choice is decided
before work starts (added after the user research of problem 1.14 to 1.18):

1. **Several terminals at once** (problem 1.14, the largest request users of other tools make). D1
   draws the panel with room for up to four panes; the first version ships one pane and the
   next-waiting key; slice W4 adds two to four panes right after W3. P2 reads the page's memory with
   four panes in the app's own WebView, and that reading is W4's budget. *Why:* the request is the
   largest, and one pane first keeps the first screen as near as it was.
2. **After the beta: review, then survival, then bots.** The order after step 3 is C1 with the
   review step (below), then step 4, then track B. *Why:* the first version's loss is loud and
   bounded (7.7), while without the review step a person who already runs agents elsewhere has no
   reason to move them into Atlas, and survival would be built for nobody. *Falsifier:* if the walk
   on the beta finds losing agents the larger annoyance than a wrong headline or a missing review,
   step 4 moves first; if a wrong headline is the largest, the word table comes before either.
3. **Review in the product's own terms** (problem 1.12, criterion 19; "What only Atlas does" in the
   problem definition). C1 (Changes on one worktree) right after the beta, then a review step with
   its own spec and record: from a session's row, what its worktree changed against its base, with
   the concepts, decisions and wiki pages the changed files belong to. *Why:* this is the part no
   terminal tool has.
4. **The screen model stays `alacritty_terminal` 0.26.0, measured in P3 against `vt100` 0.18.1.**
   The hope was that `vt100`'s own writers (`state_formatted` and its kin) would spare T2 the
   snapshot writer. They do not: they missed the screen at 2,126 of 2,825 cut points (no history, no
   primary screen under the alternate one, no focus reporting, no scroll region). `vt100` is cheaper
   (1.9 against 5.0 MiB a session at 120x40) but fails two fixtures no writer can fix: three of 22
   everyday strings end in a different column than the page's terminal, and its cells cannot hold
   strikethrough, links, line drawing or bold with dim, so a re-attached screen would differ from the
   live one; its writer also clones the model, up to 28.9 MiB more while it writes. `alacritty`
   matched all 22 strings and, with a writer of about 220 lines and a forwarding handler, 0 of 2,825
   cut points and 1,000 of 1,000 history lines. What P3 found T2 must also hold: a cut never falls
   inside a grapheme; a snapshot of 3 to 4 MiB is sent in pieces under budget 5; the scroll region is
   tracked per screen (the library keeps one, the page's terminal one per buffer); the second device
   attributes reply carries Atlas's version, not the library's; tab stops, palette changes, shift-out
   and the keyboard-flag stack are restored or named as not restored.
5. **A panic in one session ends that session, not the app.** Every thread a session owns runs its
   loop under an unwind guard; a panic ends that session as `Failed` with the reason "Atlas's
   terminal code failed", releases its descriptors, and leaves every other session running. The
   release profile unwinds today (`src-tauri/Cargo.toml` sets no `panic`), and stays so while hosted
   terminals live in the app process.

Not for the owner now: where a bot's "when" lives (default: in its file; the bot spec decides).

---

## 15. License and clean-room check

**The rule followed.** Ideas only. No code, comment, sentence, identifier, file or folder layout,
message name, configuration key, number, screen text or look was taken, including "adapted". This
document was written from Atlas's own repository, the experiments, the reviews and two study
reports, with no reference source open. Neither studied project's name, nor its company's, appears
in this document, the [problem definition](./2026-12-01-atlas-core-problem.md) or the
[slice plan](./2026-12-01-atlas-core-slices.md).

**The learned-from table is not in the repository.** The owner keeps it outside, and it is never
committed, quoted in a brief or pasted into a pull request. What the repository gets is the
statement below.

**What was read, and under which license.**

| Checkout | License found | Read |
|---|---|---|
| An open-source agent IDE | MIT at the root (read) | by one study agent: guides, bug write-ups, baseline files and script names, comments and listings of the project's own source; function bodies rarely |
| An open-source bot workspace | MIT at the root (read) | by one study agent: documents, API descriptions and their tests, selected modules' comments, the change log, root guides |

By the architect, from the two checkouts: the two root license files, a listing of nested license
and notice files, and **counts** of how often candidate Atlas words occur. No source text entered
these documents by that route.

**What was skipped, and why.** In the agent IDE: patches to third-party packages, a cloud folder,
bundled third-party resources, the mobile app, a folder generated from a third party's schema
(Apache-2.0), one legacy plugin fixture with its own header, a third-party notices page beyond its
headings (it names a font license, OFL-1.1), and two files inside cited folders that carry
third-party markers. In the bot workspace: one component with a third-party header, brand-mark
assets, generated clients, a helper that wraps a third-party SDK with no license statement,
examples, the mobile app, a browser extension, a management agent and adapter sources. No file under
GPL, LGPL, AGPL, MPL, SSPL, BUSL or a source-available license was found in the areas studied. Each
study agent read three guide files before the license-first rule reached it and checked afterwards
that they are first-party under the root license.

**What decision record 1 should say**, as a draft:

> The approach to agent terminals (a terminal held by Atlas with a screen model beside it, a web
> terminal for drawing, state taken from the agent tool's own hooks) and the choice of libraries
> were learned from studying an MIT-licensed agent IDE project. Nothing was copied: no code, text,
> names, layout, protocol, numbers or look. Atlas designed differently: terminals inside the app
> first and a separate holder only for survival; hooks passed on the command line for one session,
> with no settings file written; a helper that reads nothing and sends one word; the word table as
> data the app sends; one answerer for terminal queries, in the model; nothing a session said on
> disk; no trust accepted for the person; status as three questions with a bounded "cannot tell";
> and, for survival, proof by a keychain-held secret with locked frames.

**Names.** Chosen by counting, case-insensitively, in both checkouts. Zero occurrences in both:
`terminal-keeper`, `keeper-protocol`, `session-progress`, `session-terminals`, `hosted-sessions`,
`notice-helper`, `turn-engine`, `standing-work`, `repository-state`, `atlas-contract`, `core-link`,
`KeeperLink`, `WaitReason`, `HostedSessionStatus`, "notice socket", "app socket", "fact sheet",
"mandate", "word table", "stand-in agent", "rule crate", "service crate". One occurrence in one
checkout, as an ordinary phrase: "start plan", "locked frame", "screen request". Earlier candidates
that occur there as names were replaced before this document was written. Kept although common
English or already Atlas's own: status (a session's state on its row; the type is
`HostedSessionStatus` because the shorter name occurs in one checkout as a name), signal, topic,
door, stream, port, allowance (`round-allowance.ts`), turn (`turn-run.ts`), "needs you" (the title
of the Work status spec, which is the provenance to cite), "connected source" (Atlas's
`connect_project_source`).

**Numbers.** These documents carry no number from either project. Every figure in sections 5.11 and
18 was measured for this design, in experiments kept outside the repository; frame size and flush
interval are left to the widget slice's own measurement.

**Dependencies.** Each license was read on 2026-12-01 from the package's own manifest in the local
Cargo registry, from `cargo metadata --offline --locked` over the experiment tree, or from `npm
view`, and judged against the allow-list in `docs/engineering/third-party-code.md`; the independent
review re-checked the table and found it exact. The gate that counts is `pnpm licenses:check` and
`pnpm notice:build` on the branch that adds them.

| Library | Version | SPDX | New to the repository | Needed from |
|---|---|---|---|---|
| `portable-pty` | 0.9.0 | MIT | yes | the first terminal slice |
| `alacritty_terminal` | 0.26.0 | Apache-2.0 (its text travels through `notice:build`; no NOTICE file to carry) | yes | the first terminal slice |
| `vte` (through the model) | 0.15.0 | Apache-2.0 OR MIT | yes | same |
| the 74 packages of that tree (the three above and `libc` among them) | | 46 `MIT OR Apache-2.0`, 13 other spellings of that pair, 6 MIT, 3 Apache-2.0 with the LLVM exception as one option, 2 `Unlicense OR MIT`, 1 Apache-2.0, 1 `MIT OR Apache-2.0 OR Zlib`, 1 `BSD-2-Clause OR Apache-2.0`, 1 `(MIT OR Apache-2.0) AND Unicode-3.0`. No MPL, LGPL, GPL or AGPL | 15 names are new to `src-tauri/Cargo.lock`, 3 more (`nix`, `winreg`, `cfg_aliases`) are a second version of a name already there, and 56 are already in it | same |
| `@xterm/xterm` | 6.0.0 | MIT; declares no dependencies | yes | the terminal widget |
| `@xterm/addon-unicode11` | 0.9.0 | MIT; declares no dependencies | yes | the terminal widget |
| `ts-rs` | 12.0.1 | MIT | no; it becomes an optional dependency of contract and domain crates behind the `bindings` feature, still absent from a normal build | the contract seed |
| `ring` | 0.17.14 | Apache-2.0 AND ISC | no (`Cargo.lock`) | the keeper (the proof and locked frames); the allowance's keyed hash |
| `untrusted` (through `ring`) | 0.9.0 | ISC | no | same |
| `keyring` | 3.6.3 | MIT OR Apache-2.0 | no (already a direct dependency) | the keeper; the allowance key |
| `security-framework` | 3.7.0 | MIT OR Apache-2.0 | no | the keeper's channel check |
| `tauri-plugin-notification` | 2.8.1 | Apache-2.0 OR MIT (read on crates.io, 2026-12-01) | yes | the notifications of step 2 (N3); Rust raises them, so the page package is not added |

Nothing needs a decision: no MPL and nothing from the "boundary" row. Not added: a store or cache
library for the page, a protocol crate for conversations, a database, a crate for the clock or for
bot files, a dialog plugin for the quit question (the page draws it).

**Considered and not added.** Licences read on 2026-12-01 from the registry's own record of each
latest version.

| Library | Version | SPDX | Considered for | Outcome |
|---|---|---|---|---|
| `tonic` | 0.14.9 | MIT | RPC between programs | rejected (5.11) |
| `prost` | 0.14.6 | Apache-2.0 | its message encoding | rejected with it |
| `tarpc` | 0.38.0 | MIT | RPC between Rust programs | rejected (5.11) |
| `jsonrpsee` | 0.26.2 | MIT | JSON-RPC | rejected (5.11) |
| `tauri-specta` | 2.0.0-rc.29 | MIT | typed bindings | rejected while a release candidate |
| `postcard` | 1.2.0 | MIT OR Apache-2.0 | keeper messages | measured (E19); rejected |
| `rmp-serde` | 1.3.1 | MIT | keeper messages | measured (E19); rejected |
| `ciborium` | 0.2.2 | Apache-2.0 | keeper messages | read only, not measured; rejected with the others. (`bincode` was not weighed: its current release on the registry is a 4 KB package) |
| `@xterm/addon-webgl` | 0.19.0 | MIT | terminal drawing | measured (E22); not used |

The probes that used these (experiments E19 and E22) are measurements only and are kept outside the
repository.

Two things the packaging slice owns: `licenses:check` reads the workspace with all features, so new
member crates and the optional `ts-rs` are judged without a change; and the generated notice says
its Rust list covers "the application binary and the … sidecar", which one more bundled program (the
helper), and later a second (the keeper), make false until it is reworded.

**For the repository.** Decision record 1 carries the statement above. The study material (the two
checkouts, the pictures and the notes) is kept by the owner outside the repository. It never enters
the repository, a brief, a pull request or a commit message.

**More names**, counted the same way: zero occurrences in both checkouts for "terminal holder",
`terminal_holder`, `session-typing`, `session_dismiss`, `sessions_switch_set`, `terminal_ack`,
`terminal_detach`, `quit_question`, the `command!` macro and "Ended when Atlas stopped". `Lost`, as
the name of one state, is an ordinary word and occurs in both as one.

**Words, reasons, codes, command names and screen text, counted before any copy is written.**
Counted the same way, files that contain the string, in both checkouts, with only the numbers looked
at:

- **Renamed, because the same token or label was found:** one hook word and three closing words of
  the table in 7.6, the headline for a failed process, the label of one press, four reasons, one
  flag, the set type, four commands, three codes and one hint. This document uses only the new
  names.
- **Zero files in both checkouts after the renames:** every word of the table in 7.6, every reason,
  every code, every command name of 7.2, and every string of the headline table in 3.7, the quit
  question, the switch's line and the panel's sentences (about seventy strings).
- **Ordinary words, left as they are:** `SignIn`, `Approval`, `Question`, `Working`, `Quiet`,
  `Ended`, `Failed`, `Lost`, `touched`; and `session-start`, which follows the agent tool's own
  event name.
- **"Needs you" is kept on purpose.** It is ordinary English, and every alternative weighed also
  occurs ("Waiting for you" 29 / 77, "Your turn" 32 / 0). It has been Atlas's wording in a code
  comment since `5823523986` (2026-09-12) and in the Work status spec's title since `3c4a233df4`
  (2026-11-22), both before the study; it first ships as a label in the Workshop terminals change.
  The phrase also occurs in the agent IDE as a label. Record 1 states these facts in one sentence.

P0 writes the copy in four locales from this list and runs the same count over its final strings
before its pull request.

---

## 16. Assumed, and what settles each

| Assumed | Settled by |
|---|---|
| The rows of the Claude Code word table still marked "read" (7.11 lists them) | looked for in the walk on a beta; each is one row of data |
| The permission notice does not fire after a quick answer | one line in the walk |
| A dialog of the agent tool is answered by keys, never by a mouse press | the walk; an adapter flag if false |
| Korean typing, Shift+Enter, wheel and selection in the real WebView | the typing probe, with the owner typing |
| The agent tool asks to trust each new worktree folder | one manual start in the first walk |
| Page memory in the real WebView is close to what the headless browsers showed, and reusing one terminal is the cheaper way there too | one reading in the typing probe, after forty cycles, both ways; then the count checks of section 18 |
| The agent tool applies its matchers as its reference says | a test of the strings under the stated rule; the first minutes of the walk; the reserve table if not (7.6) |
| The window's close request can be held as the framework documents | the shell slice; if it cannot, a closed last window gives rows "Ended when Atlas stopped" and the start dialog says so |
| The model library keeps memory nowhere the ceiling does not count | the E24 fixtures under a counting allocator, run again on every upgrade of the library |
| The `topics!` macro, the `bindings` feature and typed Tauri commands are pleasant enough that builders do not work around them | the compiled design note; the in-flight spec's stream as second user |
| The protocol client behaves the same in Rust | goldens from the page client |
| The clock in Rust matches the page clock with the window closed and the app alive | one harness run; record 5 |
| The tool server's start modes can express a bot's "may read" and "may write" words | read when the bot spec is written; one test per word |
| A keeper started by a signed app survives quit, crash and update and keeps privacy access | the walk on two betas |
| The page learns it is hidden when the window is minimized or covered | a test in the real WebView with the lease; if false, the app process reports visibility itself |
| The counts of 9.3 hold on `main` (they were counted on `main` plus the parked redesign's fourteen files) | re-counted by each count's first slice |

---

## 17. How this was checked

Six independent reviews, each by an agent that had not written the design, read these three
documents against the repository and tried to break them. Every finding was fixed in the text above
or is listed as unproven in 7.11 and section 16. Twenty-five experiments (E1 to E25) and the
reviewers' own probes measured what the design rests on: the memory ceiling, the keeper's wire, the
fold of hook words, the frames to the page, the end rule. A reviewer ran the measurements again and
got the same numbers. One paid probe turn with a real agent tool (E18), after an earlier real turn
(E15), gave the order of words in a turn with a helper, an approval and a question; it was run once
and not retried. The experiments, the probes and the review reports are kept outside the repository;
this document quotes their numbers.

---

## 18. Resources: memory, CPU, energy

The owner's requirement: the design, the structure and the choice of language must account for
memory and CPU, with measurements and not estimates. This section gives the measurements, the
budgets they lead to, the language of each piece, what runs when nobody is looking, and the check
that keeps each budget.

Two rules for reading it. **A measured time is evidence for a design choice; it is never a gate in
CI** (the repository's rule: gates are counts and sizes on a fixture). **Every budget names the
slice that must first meet it.**

### 18.1 What was measured

All on one Mac, dated 2026-12-01. The experiments E*n* are kept outside the repository; a reviewer
ran each again, got the same numbers, and added probes of its own, marked R here.

| # | Measured | Result |
|---|---|---|
| E20, R | memory of 40 screen models in one process, each fed 4 MiB of agent-like output, 1,000 lines of history, **with no ceiling** | at 120 columns: **200 MiB by a counting allocator (5.0 MiB a session), 140 MB resident.** The gap is the 2 MiB the parser reserves in every session for synchronized updates: reserved pages nobody writes are not resident. At 200 columns 279 MiB; at 300 columns 378 MiB; every cell with one combining mark 543 MiB; five marks 619 MiB. By history length at 120 columns, resident: 2,000 lines 266 MB, 5,000 lines 647 MB, 10,000 lines 1,281 MB. An empty model: 2.2 MiB by the allocator, 0.3 MB resident. Parsing: 3 ms of CPU per MiB (6.6 ms on a cold first run) |
| **E24** | the same under the ceiling of 7.4 (a meter, a guard, a size limit), by a counting allocator, peak for one session over the whole run | 120x40 agent output, plain ASCII, Hangul, links, a 1.9 MiB synchronized update: **5.0 MiB**, 1,000 lines kept. 200x40: 7.0. 250x100 (the largest size): 8.9. Every cell with a combining mark: peak 9.5, then 6.8 with 382 lines kept; five marks: 9.3 and 305 lines; decomposed Hangul: 9.3 and 793 lines. A new 900-byte link on every cell: 6.8. Half a million marks on one cell: 2.6. A 4 MiB string that never ends: 2.3. Titles pushed 6,000 times: 2.3. Resized 120 to 200: 8.0; 200 to 80: 9.0; 200 to 250: 9.6 (rebuilt once). **Highest steady figure 9.64 MiB; one rebuild held 10.46 MiB for its moment.** CPU with the guard and the meter: 4.3 ms per MiB of ordinary output, 10 to 16 ms when every cell carries marks |
| E23 | 1, 16 and 40 terminals whose program is silent (a blocked reader thread and a model each), for 10 s | CPU in the holder: 2.2 ms in 10 s, **the same for 1 and for 40** (the cost of taking the measurement). Open descriptors: 3 a session (R). An agent that is working redraws a status line several times a second; those bytes are parsed for every session, at 3 ms per MiB, far below a millisecond a second |
| E21 | folding one hook word (check its form, look it up in the word table, apply it, recompute the headline) | **16 ns.** On the order of words of the real turn, 10 of 14 words publish a signal under the rules of 3.7 (MEASURED E25); the earlier "43%" was a synthetic loop |
| E21 | sizes as JSON | one signal: 66 B. One session row: 337 B with a 26-character repository path and a 20-character worktree name. The session list at 40 such rows: 13.3 KiB, built in 8 µs |
| E13 (PRIOR) | the Workshop board at 50 worktrees and 30 sessions | 26 KiB |
| E22, R | page memory of web terminals in a headless Chromium, each fed 2 MiB, exact heap after a forced collection | default renderer, 1,000 lines: **2 to 3 MB of heap a terminal**; 9.2 MB at 5,000 lines. The page's process grew 43 to 45 MB for the first terminal and 7 to 12 MB for each further one. After disposing every terminal the **heap** returned to within 1 MB of the start; **the process did not** (96 to 139 MB and still 139 for one terminal) |
| R | one terminal on screen at a time, forty sessions shown in turn, the page's process | Chromium: dispose and recreate 92 to 185 MB, 133 MB after 30 s; reuse one terminal 92 to 178 MB, 138 MB after 30 s. **A WebKit build (the app's engine family; still not the app's WebView): dispose and recreate 124 to 406 MB and still 405 MB after 30 s; reuse one terminal and reset it between sessions 124 to 245 MB, flat** |
| R | page time to take 1 MiB into the web terminal | written as frames come: 19 to 22 ms at 1 KiB frames, 6 to 9 ms at 16 to 64 KiB. Next frame only after the previous was drawn: 108 to 512 ms |
| E6 (PRIOR) | a raw channel from Rust to the page | 17.8 MiB a second at 1 KiB frames, 252 at 16 KiB, 889 at 64 KiB: **56 ms of CPU per MiB at 1 KiB frames, 4 ms at 16 KiB.** One call from the page to Rust: 0.135 ms |
| E19, R | the keeper wire (5.11) | a state message as JSON: 171 B, 0.5 µs. Encoding terminal bytes as base64 in JSON: 1.2 ms per MiB; as a raw frame: 0.05 ms. **The whole road, locked and across a Unix socket, both ends: 3.1 ms per MiB at 1 KiB frames, 1.9 ms at 16 KiB.** Locking alone: 1.38 ms per MiB with one of the library's two ciphers, 0.35 ms with the other |
| R | one capture of the shell's environment (login and interactive) | 0.53 s |
| R | one agent tool process on this Mac | 922 MB resident |
| E1 (PRIOR) | one `git` process; `git status` here | at least 8 ms; 50 ms |
| The in-flight spec (VERIFIED `docs/specs/2026-11-29-app-logic-in-rust.md:72-90`) | the vault at 20,000 notes, computed in the page as today | layout 5,981 ms of CPU; a search keystroke 11.7 to 15.5 ms at the median; the page's steady memory 396 to 471 MB |
| Today's Workshop (PRIOR a reviewer's count) | an idle minute with Workshop open | 102 calls from five page timers |

E22's WebGL figures are not used: that run drew in software in a headless browser and says nothing
about a Mac's graphics process. The decision not to use WebGL for terminals rests on the one-context
rule alone.

What the numbers say, in one paragraph. **Rust-side costs are small and flat**: a word is
nanoseconds, a silent terminal is nothing, a busy one is 3 to 4 ms per MiB. **What costs is what is
kept and what crosses.** Kept: a session's rows and what its cells carry, which is why there is a
ceiling in bytes; and anything the page holds, where the largest figure in this whole table is not a
terminal but the vault's graph (400 MB), and the second is a page that disposes and recreates
terminals (405 MB in a WebKit build). Crossing: the number of frames into the page costs more than
parsing them does. And all of it is small beside the agents themselves: forty agent tools at 0.9 GB
each are 37 GB, and Atlas's 200 to 400 MiB for their terminals is about 1% of that. The Mac's memory
is the limit a person meets first.

### 18.2 Budgets

Each can fail, and each is a count or a size on a fixture.

| # | Budget | The number that must hold | First met by |
|---|---|---|---|
| 1 | **Idle, hosted sessions.** 40 stand-in sessions alive and silent, Workshop open, one minute on the test's clock | 0 calls from the page to Rust; 0 signals; 0 timers created by the new page code; **0 wake-ups of the holder's own threads** | W1, W3; the holder's count in T4b |
| 2 | **Idle, all of Workshop** | today 102 calls a minute, and **that stays true beside the first hosted-sessions panel until the Repository rider**: step 1 adds nothing to it and removes nothing. After the rider: 0 calls a minute while nothing changes, other than one lease renewal per lease period while the screen is visible. With Workshop closed and the test's clock past the lease: 0 calls, no watcher alive, no session-list reader alive | C1 |
| 3 | **Memory of a session's terminal, a hard ceiling** | by a counting allocator in the test, for one session's model and parser: **at most 10 MiB at every step**, on every fixture of E24 (120, 200 and 250 columns; 100 rows; every cell with one and with five combining marks; decomposed Hangul; a link on every cell; a pile of marks on one cell; a string that never ends; titles pushed without end; a 1.9 MiB synchronized update with and without marks; resizes both ways), with 0.5 MiB more allowed for the moment of a rebuild. **For 40 sessions: at most 410 MiB** (40 ceilings, one rebuild, the read buffers, the one attached stream). On the ordinary fixture (120x40): at most 5.5 MiB a session and 220 MiB for 40 (measured 5.0 and 200; resident 140 MB). History never exceeds 1,000 lines | T2 |
| 4 | **Sessions** | at most 40; the 41st start is refused with a named code | T4a |
| 5 | **Bytes waiting** | for the page: per attachment, never more than 256 KiB unacknowledged; for a session with no attachment, 0 bytes buffered and 0 sent. For the program: at most 64 KiB of answers the model wrote back (4 MiB of a query fed to a program that never reads: 64 KiB held, the rest dropped and counted) and one write of at most 64 KiB of typed input. These are outside budget 3's 10 MiB and inside the 410 MiB | T2, T4b |
| 6 | **Web terminals alive in the page** | one terminal object for each terminal pane on screen (first version: at most 1), **kept for the pane's life and reused**: showing another session resets it and writes that session's snapshot. After forty show-and-leave cycles the count of terminal objects, of DOM nodes under the pane and of listeners equals the count after the first cycle. Open `terminal_bytes` streams: one for the session on screen, 0 for any other, 0 with the window hidden | W2 |
| 7 | **History in the page** | the web terminal's own history is 1,000 lines, the model's number, so a re-attach restores all of it | W2 |
| 8 | **One renderer** | the WebGL add-on is not in the bundle (a check over the lock file and the built assets) | W2 |
| 9 | **The terminal library loads on demand** | absent from the initial bundle; loaded when the first terminal opens | W2 |
| 10 | **A signal** | at most 100 B; ids and a number only (the `topics!` macro) | C0 |
| 11 | **The session list** | each repository's path appears once in the sheet and rows point at it; a branch name is cut at 120 bytes and a worktree's id at 64, each with a mark. **At most 32 KiB at 40 rows on the longest-names fixture** (four repositories with 1,024-byte paths, every name at its cut); 13.3 KiB measured with ordinary names. Building it runs no `git` process | T4a |
| 12 | **The Workshop board** | names cut the same way; at most 64 KiB at 50 worktrees and 40 sessions on the longest-names fixture (26 KiB measured with ordinary names and 30 sessions) | C1 |
| 13 | **Redraws** | one changed row among forty redraws one row; one signal causes one refetch; a signal during a fetch causes exactly one more | W1 |
| 14 | **Words** | one word causes at most one signal, and none when the headline, the helper count and the life are unchanged. On the real turn's order that is 10 signals for 14 words (MEASURED E25) | N2 |
| 15 | **Timers that ask for facts** | 19 `setInterval` sites today; the count only falls, and no new folder adds one | W1 (no new one); C1 (Workshop's five); B1 (the runner's tick) |
| 16 | **Nothing that grows with the vault is a fact sheet** | every fact sheet has a ceiling fixture; anything larger is a stream or a paged read (5.6) | C0 (the rule), then each sheet's slice |
| 17 | **The vault at 20,000 notes** | owned by the in-flight spec, which moves the layout, the search and the graph out of the page (positions at 8 bytes a node, 160 KB at 20,000) and has its own harness budgets. **These are the largest numbers in this section (5,981 ms, 396 to 471 MB) and nothing in steps 1 to 4 lowers them**; the contract seed only unblocks the slices that do. This design adds no copy of the vault to the page | that spec's slices; C3 |
| 18 | **Frames to the page** | a 4 MiB burst fed in 1 KiB reads, with the fake page acknowledging after every sixteenth read: at most 260 frames, none over 64 KiB. One read with nothing unacknowledged: one frame, at once | T4b |
| 19 | **`git` processes** | the session list and every session command: 0. After the rider, with a counting runner at 50 worktrees: a full board build runs at most 1 listing and 1 status per worktree (51); a batch of file events that touches one worktree runs at most 2 | T4a (the zero); C1 |
| 20 | **Watchers while a screen holds the lease** | at most one event stream per granted repository and one per linked worktree folder outside it (at 50 worktrees under one root: 1); one batch of events raises a topic's number once; 0 after the lease | C1 |
| 21 | **What a start costs** | the shell's environment is captured once in an app run: the first start runs one shell, every later start runs 0, until the person asks for it to be read again | T1, T4a |
| 22 | **Descriptors and threads** | 3 descriptors and 3 threads a session (a reader, a writer, a watch on the exit); at 40 sessions 120 and 120, under the limit the app already raises (`app_shell/open_file_limit.rs`). With the switch off, or before the first start: none | T4b |
| 23 | **Windows** | the first version opens no window and no second WebView; the quit question is drawn by the page | T4b |

**Bots have no budget here.** A run's memory, how many runs may be alive at once (today's rule is
one at a time), and the tool server each conversation starts are numbers the bot spec must bring
with its own measurements; nothing in this section covers them.

**Page memory, and why the pane keeps one terminal.** Disposing a hidden terminal looks cheap on a
measurement of the JavaScript heap. A reviewer's probe measured the page's process instead, in the
use this design really produces (one terminal on screen, forty sessions shown in turn): in a WebKit
build, disposing and recreating took the process from 124 to 406 MB and it stayed there; keeping one
terminal for the pane and resetting it between sessions ended at 245 MB, flat. So the pane owns one
web terminal for as long as the pane exists. A session that is not on screen still costs the page
nothing: no stream is open for it, and the app's model, the one copy that is always there, sends a
snapshot when it is shown. Neither figure is from the app's own WebView; the typing probe, which
runs a web terminal there before any terminal code is written, takes that reading (slice P2).

### 18.3 Which language for which piece

| Piece | Language | Why, by the numbers | Where the risk is, and its bound |
|---|---|---|---|
| Rules: the fold, the key parser, the word table, mandates, ceilings, schedules | Rust | 16 ns a word; tested with no window; the tool server can link the same code | none measured |
| PTYs, the screen model, snapshots, the end rule | Rust | 3 to 4 ms per MiB; nothing while the agent is silent; 5 MiB a session at ordinary widths; the libraries exist in Rust under permissive licences; no async runtime needed | what is kept: the ceiling of budget 3. The model library is a 0.x release and the ceiling reads its internals: section 19, dependency upkeep |
| Git, indexing, the graph, layout, search | Rust (the in-flight spec's direction, already decided) | in the page today: 5,981 ms of layout CPU and 396 to 471 MB at 20,000 notes | that spec's budgets |
| The keeper and its wire (next step) | Rust; JSON for control, raw frames for bytes | encoding is the small part (0.05 ms per MiB raw); locked and across the socket the road costs 3.1 ms per MiB at 1 KiB frames and 1.9 at 16 KiB, about what parsing costs | frame count and the cipher: bytes are joined into frames of up to 16 KiB before locking, and the cipher is the one that measured cheaper here (5.11) |
| The notice helper | Rust, standard library only | 3.5 ms a run, which is the cost of starting any process (PRIOR E4); a script would start slower and inherit more of the person's environment | it runs once per registered hook event, started by the agent tool: at 3 a second about 1% of one core, in the worst second (32, all forty sessions peaking together) about a tenth of one core. The bound is which events are registered: not every tool start, not every batch (7.6) |
| Drawing, input, routing, copy | TypeScript in the WebView | the system's text input, Korean included, lives in the WebView; the design system is there | below |

**Where the WebView is the risk, and how each is bounded.**

- *Terminal drawing.* One web terminal per pane, kept and reused, the default renderer, 1,000 lines,
  no stream while hidden (budgets 6 to 9). The page costs 2 to 7 times what the Rust model does for
  the same bytes (6 to 22 ms per MiB against 3), and the crossing more than both at small frames, so
  bytes cross in few frames (budget 18) and only for the session on screen. A page that falls behind
  is never waited for: the stream stops at the cap and restarts from a snapshot (budget 5). The
  bytes of the session on screen are parsed twice, once in Rust and once in the web terminal;
  drawing cells from the Rust model on a canvas would save the second parse and lose the system's
  text input, selection and screen-reader mode, which is where the risk is.
- *Large lists.* A list with a ceiling is a fact sheet whose rows keep their identity, so one change
  redraws one row (budget 13). A list without a ceiling (history, audit lines, a long change list)
  is a paged read, drawn a page at a time.
- *The map.* One WebGL context in the whole app (the existing rule), which is why terminals do not
  take one. What the map computes moves to Rust by the in-flight spec; the page draws.
- *Workers.* New page code computes nothing worth a worker. The in-flight spec already weighed page
  workers and rejected them: no stall, but "CPU and battery unchanged, a third copy of each rule"
  (VERIFIED that spec, its options table).

**Would another language be better for some piece?**

| Idea | Verdict |
|---|---|
| A native terminal view (Swift) in place of the web terminal | Not now. It would save the page's 45 MB and the second parse, and use the system's text input directly. But a native view sits above the WebView, so no dialog, menu or tooltip of Atlas could cover it; it would be macOS only, where the web terminal also carries to Windows and Linux; and it is a third toolchain. **It becomes the answer if** the typing probe fails for Korean in the WebView, or budgets 6 to 9 cannot be met in the real app |
| C, C++ or Zig for terminal parsing | No. Nothing measured is slow there (3 ms per MiB), and it is parsing of outside input on a security surface, where memory safety is the point |
| Go or Swift for the keeper | No. The keeper's body is the holder's Rust code moved into another program (7.9); a second language would be a second implementation, with a collector's pauses in the path of keystrokes |
| WebAssembly in the page for the model | No. The model must live outside the page so that a session nobody watches costs the page nothing; the in-flight spec rejected the same idea for the graph |
| A script for the notice helper | No: slower to start, and it would run inside whatever the person's shell environment happens to be |

### 18.4 Energy: what runs when nothing happens, and when nobody is looking

- **No polling in anything new.** A reader thread waits in the kernel for bytes; the notice socket
  waits for a connection; the watch on an agent's exit waits for that exit. None wakes on a clock
  (E23). The new page code has no timer at all (budget 1).
- **Two deadlines exist, each only while its thing is open.** A reader waits at most 150 ms for the
  end of a synchronized update a program has opened (7.4). An End waits at most two seconds for the
  programs it signalled (7.7). With no update open and no End in progress, nothing in the holder is
  waiting on a clock.
- **What step 1 does not fix.** While Workshop is open, today's board still makes its 102 calls a
  minute beside the new panel, until the Repository rider (budget 2). That is the true idle cost of
  the first screen and it is today's, unchanged.
- **Watchers are joined and leased** (the Repository rider). One file-event stream per watched
  repository, with the system's own batching; a batch raises a topic's number once. A watcher lives
  only while a visible screen renews its lease.
- **When the window is hidden or minimised** the page detaches its terminal stream (budget 6) and
  stops renewing leases, so watchers end when the lease runs out. A browser spec hides the page and
  counts open streams and frames drawn: both 0. Whether the WebView reliably tells the page it is
  hidden is assumed (section 16); if it does not, the app process reports visibility itself.
- **What still runs with Atlas in the background**, and only this: the hosted agents' terminals
  (their bytes are parsed as they arrive, their words folded); the notice socket; a conversation's
  turn already in progress; standing work's clock, which after B1 is one timer set for the next due
  time and not a tick; the embedding worker if an index build was already running. The agents' own
  CPU is the agents'.
- **What stops being true of today**: Workshop's five page timers and their 102 calls a minute (C1),
  and the rounds runner's `setInterval` tick in the page (B1).

### 18.5 The check that keeps each budget

| Budget | Check (a count or a size; each proved with a planted failing case) | Where it runs |
|---|---|---|
| 1, 13, 15 | the page-link tests count calls, signals, refetches and row renders on a fake runtime with the test's clock; a planted `setInterval` in a new folder fails the timer count; the holder's test counts its threads' wake-ups over a silent minute | unit tests |
| 2, 19, 20 | with the page gone and the test's clock past the lease, the count of live watchers and readers is 0; a counting runner counts `git` processes per build and per batch; the count of event streams at 50 worktrees | the Repository crate's tests |
| 3 | the fixtures of E24 under a counting allocator: the peak for one session, and the total for forty. The same test is the one that fails when the model library is upgraded and keeps memory somewhere new | the terminal crate's tests |
| 4, 11, 19, 21 | the 41st start is refused; the longest-names sheet is under its ceiling; a counting runner sees no `git` process and one shell for many starts | the service crate's tests |
| 5, 14, 18, 22 | bytes buffered and sent for an unattached session are 0; signals per scripted word; frames of a scripted burst; descriptors and threads at 40 sessions | the holder's tests with the stand-in agent |
| 6, 7 | a browser spec counts terminal objects, DOM nodes under the pane, listeners and open streams over forty show-and-leave cycles and with the page hidden | browser specs on the typed fake |
| 8, 9 | the WebGL add-on is not in the lock file; the terminal library is not in the initial chunk | the existing bundle checks |
| 10, 16 | the `topics!` compile-fail test; a fact sheet entry without a ceiling fixture fails the table's test | the contract seed's tests |
| 12, 17 | the board fixture's size; the in-flight spec's own harness | C1; that spec |
| 23 | the count of windows and WebViews with a session alive and the quit question open is 1 | the shell slice |

Two readings are taken once by hand, because no count can stand in for them: the page process's
memory in the app's own WebView after forty show-and-leave cycles, both ways (slice P2), and forty
stand-in agents printing while the map is used (the walk, R2).

---

## 19. Quality attributes: one pass

The owner asked that everything be considered, not only speed and memory. One row per attribute:
what is decided, on what evidence, which check holds it, and which slice owns that check. **D**
decided here, **M** measured (for this design, or by the named experiment), **A** assumed until the
named step.

| Attribute | Decision | Evidence | Check (can fail) | Slice |
|---|---|---|---|---|
| **Reliability: a crash** | nothing of a session's content is on disk, so there is nothing to repair; each session that was alive gets a row "Ended when Atlas stopped" (7.7) | D; M a holder that dies takes its terminal's program (E3) | the app started with a planted line file shows those rows; a line for a folder never granted shows nothing | T4b |
| **Reliability: a page reload** | sessions live in the app process; the page re-attaches from the model's snapshot | D, with a criterion: the snapshot writer does not exist yet and is the largest piece of the screen slice (7.4) | after two reloads, one sink per window; the terminal shows the same cells | C0, T4b, W2 |
| **Reliability: an update** | the end rule runs before the restart; the offer names how many agents end | D | with a live session the offer names the count | R1 |
| **Reliability: partial failure** | every failure is a named code the screen draws; no retry loop, no timer. A start that fails half-way leaves no terminal and no line on disk; End answers how many ended and how many still run | D | a start refused at each step leaves the list and the folder as before; no result value means "nothing left" | T4a, T3 |
| **Integrity of the person's files** | hosted sessions write nothing in the vault or the worktree. Atlas's own writes keep their rules: a write names the version it was shown (`expected_mtime`), a save in progress finishes its rename at exit (VERIFIED `lib.rs:491`), "a yes is for what was shown" (3.8). Atlas's own small files are written to a temporary name and renamed; a damaged one is read as empty and named in the row's detail | D; VERIFIED | the existing write tests; a truncated settings or line file starts the app with the switch off and no rows | T4b; B0c, B3 |
| **Security and privacy** | the threat model once (4.3); eleven doors (5.8); the exception and its promise (7.8); allowances under a keychain-held key (8.1) | M E7, E8, E14; a reviewer's probe | the gates of 7.8 and 9.2 | T3, T4b, N2, B1 |
| **Start-up time** | with the switch off, or before the first session is started, the app runs no terminal code: no socket, no thread; at most one small file is read. The web terminal is not in the first bundle | D | after start, the count of sockets and threads equals today's; the library is absent from the initial chunk | T4b, W2 |
| **Size of the app** | accepted as measured | M a program with a PTY, a screen model and reader threads is 0.4 MB larger, stripped, than an empty one (the app's binary today: 44.9 MB). The web terminal is 489 KB (120 KB compressed) and its width add-on 52 KB (16 KB), loaded on demand. The helper depends on the standard library only. 15 package names are new to the lock file and 3 more are a second version of one already there | the helper's dependency closure is the standard library; the packaging slice writes the sizes before and after into its pull request | N2, R1 |
| **Responsiveness under load**: forty sessions printing while the map is open | parsing runs on each session's own thread, never on the main thread or in the page; the page receives bytes for the one terminal on screen, bounded by what it has acknowledged; a signal goes out only when a headline changes | M 3 to 4 ms of CPU per MiB in Rust, 16 ns a word (E20, E21, E24); the page takes 6 to 22 ms per MiB and the crossing 4 ms at 16 KiB frames (a reviewer's probe, E6). A the page stays smooth with the map open | for a session not on screen, 0 bytes reach the page; one changed row redraws one row. Once, in the walk: forty stand-in agents printing while the map is used | T2, W1, R2 |
| **Accessibility** | the session list is a list whose rows carry their headline as text; a change to "Needs you" is announced once, politely, not once per word. Every act is reachable from the keyboard. A terminal takes Tab and Escape for itself, so entering it is an explicit key and one stated shortcut always leaves it; the panel shows that shortcut. The activity mark does not move under the system's reduced-motion setting | D in the approved screens. A the web terminal's screen-reader mode works with VoiceOver in the WebView | a keyboard-only browser spec starts, opens, leaves and ends a session without a pointer; `pnpm ui:audit`; one VoiceOver pass in the walk | D1, W3, W2, R2 |
| **Localization** | four locales (VERIFIED `messages/`: en, ja, ko, zh). A headline is a closed code the page translates: seventeen strings a locale, and no sentence is built from parts other than a count. Rust sends no prose for these screens, which is one reason the page draws the quit question. The panel's copy is in message files of its own | D; A Korean input in the WebView, until the probe | the existing locale parity check over the new files; the typing probe's list | W3, N3, P2 |
| **Testability** | every domain function runs with no window; the stand-in agent replaces a real one; page fakes are typed from the generated table, so there is no hand-kept third copy; one suite runs on both implementations of `KeeperLink` | M the reviewers' probes | 9.1 and 9.2 | C0, A0, W1 |
| **Observability without telemetry** | nothing is sent anywhere. What exists is local: the detail behind each row (evidence, counters, helpers, where the environment came from, words ignored), failures as a code with the machine's own detail, and the app's existing local log. No terminal byte, environment value or hook payload is ever written to a log | D | planted markers stay on their road (9.2); the app opens no connection (the no-port gate and the existing audit tests) | T4b |
| **Maintainability for one person** | no slice adds more than one crate. Step 1 adds four crates, one test program and one app module; step 2 adds one program; the next step adds two. **What can be deleted later:** the line file and its "Ended when Atlas stopped" rows (with the keeper); the copied repository choice and the one path parameter (with C1); the switch (after it defaults on and a release has passed); the legacy list (at zero); the page's conversation client (one release after B0d) | D | a new crate must be registered in `family_boundary.rs`, which the lead owns; each "deleted later" item is a line in the slice that deletes it | the lead |
| **Portability** | macOS first. Windows and Linux builds compile without the terminal crates and Workshop shows one honest line. The seam for them is fixed: terminals sit behind `KeeperLink` and `session-terminals`, so another system is a second implementation of those two | D | a Linux and a Windows build compile and show the line | R1 |
| **Agent tools change under Atlas** | an adapter's table is data and names the tool version it was last checked on (the paid turn: 2.1.333); the row's detail shows that version. A word with no row is ignored and counted in the detail; a tool that sends no word shows "no word yet". A reserve table built only from forms that have run is kept beside the first (7.6) | D; M on one version | a test table with an invented word is obeyed with no code change; a word with no row changes nothing; the walk re-checks the table on the beta's tool version and its first minutes choose the table | N2, R2 |
| **Dependency upkeep** | the model library is a 0.x release, and the ceiling and the snapshot writer read its internals (a 24-byte cell, the block of 1,000 rows, the 2 MiB reserve, the string buffer with no limit, the title stack). It and its parser are pinned to exact versions | VERIFIED in the pinned sources | the pin moves only when the E24 fixtures pass under the counting allocator and the replay test passes; one test asserts the cell's size | T2 |
| **Support without telemetry** | when a row is stuck on a wrong headline on someone's Mac, one press in the row's detail copies it as text: codes, counters, the evidence source, words ignored, the table's version, where the environment came from. No terminal byte, no environment value | D | the copied text of a session that printed a planted marker, with a planted marker in its environment, holds neither | W3 |
| **Rollback** | the switch is the rollback: off, the app is as it is today | D | with the switch off every existing Workshop spec passes unchanged, socket and thread counts equal today's, and no terminal code is loaded | T4b, W3 |
| **Cost of the checks** | step 1 adds the unit tests of four crates, one test program (the stand-in agent) and about a dozen browser specs on the typed fake; they run inside the existing Rust and browser jobs, and no CI job is added | A, a count from the slice plan | the packaging slice states the count of tests and specs added, in its pull request | R1 |
| **Energy** | section 18.4: nothing polls; two deadlines, each only while its thing is open; a hidden page holds no stream | M forty silent terminals cost no measurable CPU (E23). A the page learns it is hidden | 0 wake-ups and 0 timers in a silent minute (budget 1); hidden page: 0 streams and 0 frames drawn (budget 6); the lease test in the real WebView | T4b, W1, W2, C1 |
| **Upgrade of files on disk** | every file Atlas writes here has a format number from its first day: the settings file, the line file, later the allowance file. A reader keeps fields it does not know; a file from a newer Atlas is shown as that and never rewritten. Allowances in the page's storage today are taken over once. The vault's contracts change by one optional key, with a decision record | D | a file with an unknown field or a higher number is not rewritten or dropped (9.2); the take-over test | T4b, B1, B2, B3 |

---

## Revisions

- 2026-12-01: first version. It states the structure after six independent reviews, so that the next
  slice (P0) can write the Workshop terminals spec against it.
- 2026-12-01: polish after reading what users of comparable tools report. Session "standing" is now
  "status", so "standing" means only a standing job; section 0 maps each name to the word most
  developers use. Added the card that holds a turn (3.8), the next-waiting key and the notification
  rule (7.1), "no keeper is ever unseen" (7.9), token ceilings and the number of runs at once
  (8.2), and three decisions for the owner (section 14).
- 2026-12-01: the open choices decided by the lead (section 14): W4 panes after W3; after the beta,
  review, then survival, then bots; P3 chooses the screen model by measurement; a panic ends one
  session, not the app.
- 2026-12-01: P3 measured the screen model: `alacritty_terminal` stays and decision 4 says why
  `vt100` was not taken; the register's `program` kind and `shared` domain are stated in 3.1; 9.1
  names the four owners as the only crates exempt from the lint; 410 MiB in 7.3; the line file
  follows 7.7; feature and widget folders renamed after the name count.
- 2026-12-04: added the Organization domain (3.2) for the organization folder's rules
  (`docs/specs/2026-12-04-organization-folders.md`).
- 2026-12-10: Workshop's exceptions moved to `.claude/rules/surface-exceptions-workshop.md`, so the
  `hosted-agent-terminal` marker that 5.9 and 9.2 look for in `surface-exceptions.md` now lives
  there; a check of markers reads both files.
- 2026-12-21: the app's TLS moved from `ring` to aws-lc-rs, so a normal build no longer compiles
  `ring` (`Cargo.lock` still names it as an option of rustls-webpki). The keeper's authenticated cipher and
  the allowance's keyed hash come from aws-lc-rs, whose `aead` and `hmac` modules follow `ring`'s;
  the per-MiB figures in the frame-locking section were taken with `ring` and are retaken when the
  keeper is built. The `ring` and `untrusted` rows of the library table stand as measured then.
- 2026-12-22: superseded by `docs/architecture/`; its experiments stay evidence there.
