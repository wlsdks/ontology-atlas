---
title: Architecture
tags: [architecture, infra, overview]
doc_type: authority
status: current
area: architecture
---

# Architecture

> 2026-07-27 update — the current architecture is a local-first, git-backed
> **meaning layer**: a folder of markdown files that records what each part of
> the product is, who owns it, what it depends on, and what proves it. People
> and AI coding agents read and write that same folder. Round 10 permanently
> removed every login and cloud-data screen. In today's route model, reading and
> contextual writing happen together on Topology, ACP writes pause in the same
> conversation for human review. The old `/ontology/studio`, `/ontology/edit`
> and `/ontology/insights` URLs only translate old links.
> Earlier cloud and retired-workbench design notes are in `docs/archive/`.

This file describes the app as it is. The target structure of Atlas below the
page, and the page's side of its joint to Rust, is in
[`docs/architecture/`](architecture/README.md): one catalogue and dispatcher,
one door for acts, owners of facts, the turn engine and the bot. Where the two
differ, this file says what runs today and the package says what it becomes;
each slice of [its migration](architecture/migration.md) updates the sections
here that it changes. The page's own layout (routes, layers, the URL, languages)
stays in this file.

## High-level shape

```
┌────────────────────────────────────────────────────────┐
│ User                                                    │
│ ├─ /                       who is asking decides —     │
│ │                          gateway face in a plain     │
│ │                          browser, map or first run   │
│ │                          in the installed app        │
│ ├─ /all-projects           Open projects as small maps │
│ ├─ /for-you                Needs you: what only the    │
│ │                          person decides, any agent   │
│ ├─ /topology               map + contextual write     │
│ ├─ /architecture           harness: improve ·         │
│ │                          context · guardrails ·      │
│ │                          checks                      │
│ ├─ /docs                   map's Documents view:       │
│ │                          concept documents + sets    │
│ ├─ /library                wiki: sources + pages       │
│ ├─ /unknowns               compatibility → /changes    │
│ │                          ?view=unverified            │
│ ├─ /teach                  teach the AI a job, then    │
│ │                          have it done                │
│ ├─ /today                  what might break, what is   │
│ │                          owed, what arrived          │
│ ├─ /organization-map       an organization folder's    │
│ │                          documents as a graph        │
│ ├─ /flow                   one process's steps, left   │
│ │                          to right, row by doer       │
│ ├─ /organization           how an organization runs:   │
│ │                          organization folders only   │
│ ├─ /measures               each goal's number over     │
│ │                          time, against its target    │
│ ├─ /deliverables           what the engineer sends,    │
│ │                          each line with its basis    │
│ ├─ /automations            ontology reviews + document │
│ │                          rounds + run history        │
│ ├─ /ontology               thin redirect → /topology   │
│ ├─ /ontology/edit          compatibility redirect      │
│ ├─ /ontology/studio        compatibility → topology    │
│ ├─ /ontology/insights      compatibility → map         │
│ ├─ /git                    Git: repository · ontology  │
│ │                          tabs                        │
│ ├─ /changes                Review: to review ·         │
│ │                          unverified · merged         │
│ ├─ /work-status            Work: tasks · sessions ·    │
│ │                          timeline · resources ·      │
│ │                          worktrees                   │
│ ├─ /agents                 Agent setup: chat · MCP ·   │
│ │                          models tabs                 │
│ ├─ /mcp                    compatibility → /agents      │
│ ├─ /projects               Domains: project list       │
│ ├─ /project/fallback       project detail + editor     │
│ ├─ /overview               website home: the landing   │
│ ├─ /download               release files and checks    │
│ └─ /guide · /changelog     gateway reading (vault md)  │
├────────────────────────────────────────────────────────┤
│ App layer                                               │
│ ├─ Vite 8 + TanStack Router (file routes)              │
│ ├─ use-intl /[locale]/ (en, ko, ja, zh)                │
│ ├─ static folders: app (embedded) + site (prerendered) │
│ ├─ Tauri shell (the installed local workbench)          │
│ └─ TaxonomyProvider · ToastProvider · MotionProvider   │
├────────────────────────────────────────────────────────┤
│ Data sources (mode-aware)                               │
│ ├─ vault           Tauri native bridge → user disk      │
│ │                  (`src/entities/vault-session/`)     │
│ └─ no folder       the app's "no folder loaded" state  │
│                    (first run, restore, folder switch) │
└────────────────────────────────────────────────────────┘

       ↑ stdio JSON-RPC

┌────────────────────────────────────────────────────────┐
│ MCP server (Rust, app version)                          │
│ ├─ read tools     connection/git proof · list/get/find ·│
│ │                  compile_ontology · query_ontology ·  │
│ │                  analyze_repo_structure · infer_imports│
│ │                  inspect_architecture                 │
│ └─ write tools    add_concepts · add_relations ·        │
│                    remove/replace relation · patch ·    │
│                    delete/rename/reclassify/merge ·     │
│                    absorb_document · connect/disconnect │
│                    project source · finalize meaning    │
│                                                         │
│ AI agent (Claude Code, Cursor, …) reads/writes the     │
│ same vault directory the user picked in /docs.         │
│ compile_ontology builds the deterministic artifact;     │
│ query_ontology answers graph-database-like questions    │
│ over that artifact without introducing a server DB.     │
└────────────────────────────────────────────────────────┘
```

There is no backend, no server database, no login provider. The user's markdown
folder — called the **vault** everywhere in this repo — is the single source of
truth. The app and the MCP server (used by the AI agent) read and write that
same folder. The app's first run writes the starter vault from
`templates/starter-vault/<locale>/` and connects agents to the bundled MCP
server; every agent read and write goes through that server.

### MCP server

The MCP server is the Rust program `ontology-atlas-mcp`, the crate
`src-tauri/crates/mcp-server`. It is one compiled program for every channel: the
macOS app and the Windows installer carry it, `pnpm mcp:build-local` places it
in `src-tauri/binaries/local/` for a source checkout, and the `.mcpb` bundle and the
container image are built from the same crate. There is no JavaScript server and
no Node or Bun runtime behind it.

`mcp/src/index.js` is only the source launcher. It starts the program built into
`src-tauri/binaries/local/ontology-atlas-mcp-<triple>`, passes arguments, environment
and the standard streams through, and refuses with the reason when the program is
missing, older than the checkout, or still being built. The `post-merge` and
`post-checkout` Git hooks start that build in the background when a pull or a
branch switch changed one of its inputs (`scripts/mcp/server-build/`), so `mcp/`
keeps running from source without anyone remembering to build. Atlas has no
command-line program. `pre-push`
waits, up to ten minutes, for such a build to end before it runs its checks, and
never starts a second one. A platform with no build target is told it is not
supported yet.

The public surface, every tool name, description, schema and annotation, is the
crate's `surface/` folder: `tools.json`, `registry.json` (the tools each mode
shows, and the retired names), `instructions.txt` and `guides.json`. The files
are the authored source and are edited by hand; no generator writes them.
Handlers are in `src/tools/` and the writers in `src/tools/writes/`; each crate
beneath the program owns one responsibility (documents and the schema in
`vault-document`, the exact text of a write in `vault-edit`, the graph and its
queries in `ontology-graph`, every file operation in `confined-files`). The
crate's README maps the program and [`mcp/README.md`](../mcp/README.md#where-things-live)
maps the folder around it.

Answers are checked against recorded goldens, the answers the deleted JavaScript
server gave, by the differential harness (`scripts/mcp/differential/`); the
release program has a size ceiling of 20 MiB (`pnpm mcp:program-size:check`).

`scripts/records/check-decision-record.mjs` watches the crate's `surface/` folder
and the launcher, because that is where a public-contract change lands.

### Runtime module ownership

The public entrypoints remain stable while internal modules own narrower work:

| Entrypoint | Internal responsibilities |
|---|---|
| `src/views/home/ui/HomePage.tsx` | Composes typed domain controllers and surface components. `home/model/use-topology-*` owns graph projection, route/index navigation, authoring, source actions, selection, keyboard/tour state, and review actions; ACP hooks own startup and session orchestration. `TopologyCommandChrome`, `TopologyCanvasSurface`, `TopologyIndexSlot`, `TopologyInspectorSurfaces`, `TopologyAgentDock`, and overlay components own their respective JSX. |
| `src/widgets/ontology-map/ui/loop/use-topology-loop.ts` | Wires camera, world, realm, interaction, and presentation state to their lifecycle hooks. Ordered frame stages own dome projection (Neural's view), world motion, physics/camera, clusters, realms, reveal, visual state, and rendering; the light stage (`light/`) prepares before the presentation stage and renders after it on its own WebGL2 canvas, which draws light only, in Flat, for an event; Neural's stage (`neural-gl/`) hands the frame's `NeuralFrame` to a three.js painter loaded on first entry to Neural, or leaves it to the canvas painter. The frame scheduler owns request/cancel, idle/yield decisions, and context recovery. Stage factories capture stable dependencies once per effect and reuse frame result objects. Viewport lifecycle and opt-in instrumentation remain separate. |
| `src/widgets/ontology-map/dial/` | The Flat dial hosts the Flat overview, whose full map `flat-graph/` paints through `DialScene.graph`: the dial model and its per-direction domain counts, order and spatial memory, links and stubs, labels, ledger, placement, fit, picking and the light source; `frame/` turns the world-space scene into pooled marks per frame and paints them. It owns Flat's paint only with no realm, lens, edge (`frame/frame.ts`); otherwise the Flat pass draws on the dial's positions. |
| `src/widgets/ontology-map/flat-graph/` | The full Flat map as an attention-lit force graph: the layout request built from Rust's model and its reply read back (`flat-layout-request.ts`; the Rust `map-layout` crate places every concept), in-session memory settled once per read, whose pins travel in the next request (`scene.ts`), attention and its crossfade (`attention.ts`), name admission per zoom step (`names.ts`, its parts in `names/`: the sides a name may take, title blocks, lit-line and zoom-step geometry, candidate order and the admission itself), and the frame painter with pooled marks (`frame.ts`, its parts in `frame/`: shared frame state, star placement and pushes, name planning, the plan, paint and probes). The dial's world, picking and probes host it through `DialScene.graph`; scoped realms still use `dial/branches/`. |
| `src/widgets/organization-map/` | The second canvas-2D painter, for an organization folder's documents only; it imports nothing from `ontology-map/` and lays out nothing. `model/` holds the node outline shared by paint and hit test (`node-shape.ts`, `hit-test.ts`), the basis stroke, placement that never moves a shown node, drag and tug offsets on the shared springs (`node-motion.ts`), focus easing and stub angles, the camera's geometry, title admission and a frame loop that sleeps at rest; `ui/` paints from `--organization-map-*` and wires pointer, wheel, pinch and keys from `shared/lib/map-canvas/`. |
| `src-tauri/crates/ontology-graph/` | `graph_compiler.rs` compiles the documents into one graph (`compiled_graph.rs`, `adjacency.rs`, `graph_hash.rs`) and `src/query/` answers `query_ontology`, one function per operation: `walks/` follows edges from a node, `selection/` picks nodes from the whole graph (the brief, health, growth and maintenance answers are there), and `plan/` is the query planner. The crate never opens a file; it reads documents `vault-document` already read. |
| `src-tauri/crates/vault-document/` + `vault-edit/` + `confined-files/` | The vault's disk layer. `confined-files` is the only crate that touches a file: every path is a type only the vault root can build, so nothing outside the vault or a source root opens. `vault-document` reads documents and the plain reads over them (frontmatter, `schema.rs`, validation, the cache). `vault-edit` makes the exact new text of a write, so a write changes only the lines it means to; applying it is the job of `confined-files`, and the checkpoint in `mcp-server` decides whether it may happen. On Windows every write of a vault or library file (a save, a new note, an imported source, an analysis record) holds its folder open (`HeldFolder`): the handle's final path must be the real path that was checked, and the file is created and renamed relative to that handle, so a junction swapped in after the check cannot carry the write out. |
| `src-tauri/src/lib.rs` | The root. The app crate holds four named places and none names another (`docs/architecture/layers.md` 4.4, held by T20 and R11), so what one needs of another, or a crate of the app, is passed in here: the grants' repository lookup, the folder watcher's listener, the Improve history to forget, and the folder and tools of a model's turn (`vault-agent/src/llm/folder_side.rs`, filled by its `vault_agent_tools/agent_folder.rs`) |
| `src-tauri/crates/confined-files/src/directory_handles.rs` + `src-tauri/src/app_shell/system_calls/` | The app's own file access and system calls; processes are `src-tauri/crates/machine-calls`'s. `directory_handles` is the one root-to-leaf `O_NOFOLLOW` walk and the folder listing, on owned descriptors through `rustix`. `system_calls/` (`macos/`, `unix.rs`) holds every `unsafe` block in the app crate, and `src-tauri/crates/model-calls/src/system_calls/` every one in the crate that asks models, and `src-tauri/crates/vault-search/src/system_calls/` every one in the crate that searches an opened folder, and `src-tauri/crates/gray-area/src/system_calls.rs` the one that hands the bundled server a descriptor: system calls no safe crate in the graph wraps, each behind a safe function; `#![deny(unsafe_code)]` in each `lib.rs` refuses `unsafe` anywhere else, and `unsafe_confined.rs` reads every file of them all whatever its `cfg`, so neither an `allow` nor a platform hides one. |
| `src-tauri/crates/work-screen/` and the crates cut from it | Running's facts. Five parts stand side by side, none on another: `session-reading` (the session list and the steps), `computer-load` (load, ports and the stop of a dev server), `worktree-files` (activity, field and pulse), `worktree-cleanup` (removal and Put back) and `build-output-clearing` (the clear and its rule). All stand on `agents-at-work`, which holds the owner of the running processes and the repository a caller names; `work-screen` stands on all, reads the worktrees and registers every part behind one door (`work_status/owners.rs`). In each, `operations.rs` declares its operations for the catalogue and `operations/<command>.rs` holds each one's input, answer and `Fetch`; they reach the app only through `Running` (`agents-at-work/src/running.rs`: the data folder and the pids of Atlas's own agent sessions), so an operation names no Tauri type. The repository a caller names is an `AskedRepository`, whose folder is reached only through its grant, asked while the read runs; `unread.rs` says why one was not read. The switches, the server stop and the cleanup are still plain Tauri commands. |
| `src-tauri/crates/vault-records/` + `src-tauri/crates/granted-vault/src/operations/` | The records of a vault as the page is told them. `vault-records` holds one type and one parser for each file over bytes someone else opened, and the one pass the logs are read with (`log.rs`); it names no path and asks no time. An operation takes the vault as an `AskedVault`, which only the grants turn into a `GrantedVault`; that alone opens the vault's `.ontology-atlas/`. `activity.jsonl` (`vault_activity_log`), `llm-audit.jsonl` (`vault_sent_log`), `rounds-ledger.jsonl` (`vault_rounds_ledger`), `map-check-result.json` (`vault_finished_check`), `agent-activity.json` (`vault_agent_heartbeat`) and `connectors.json` (`vault_connectors`) are read so. `connectors.rs` also holds the one change of its file, which keeps every byte it is not about. The page asks for it by name with the version it was told (a hash of the bytes), and the command `vault_connectors_change` (`connectors_change.rs`) reads, compares and writes through the vault's checked save; the page never holds that file's text. |
| `src-tauri/crates/automation-flow/` | An automation as a Markdown file (`automations/<name>.md` at a folder's root): `file_read.rs` reads the frontmatter's blocks and lines and the body's `## <id>` instructions, `judge.rs` is the one judge every writer passes and answers the automation or refusals that name the block and field, `layout_order.rs` and `sentence.rs` give the screen layers and the parts of its sentence as data, `file_write.rs` writes the one canonical form. `ready_made.rs` holds the organization folder's six ready-made automations in English and in Korean, built in from `templates/organization/automations/` and `templates/organization/ko/automations/`. The app's commands in `src-tauri/crates/automations/src/commands.rs` list the opened folder's files, list the ready-made ones and add one by name; an organization folder's Automations screen (`src/views/automations/ui/organization/`) draws them through `src/shared/lib/automations/`. Nothing runs an automation yet. |
| `src/views/automations/ui/AutomationsPage.tsx` | Owns lane and selected-schedule navigation. `AutomationScheduleRow` displays timing/status and targets the runner's existing actions; `AutomationRunHistory` owns latest/older result presentation; the Documents lane draws the `round-ledger` widget below the list once a document pass has run. Scheduling and execution authority remain in Library rounds. |

These modules preserve the existing React lifecycle, frame order, query result
ordering, and error contracts. The MCP program is one build, so source, bundled,
and installed callers run the same code.

### Agent instruction ownership

Atlas has several instruction channels, each with a different runtime boundary:

| Channel | Instruction owner | Delivery and scope |
|---|---|---|
| Vault conversation | `src/features/vault-agent/model/system-prompt.ts` (`buildSystemPrompt`) | `use-vault-agent.ts` passes the assembled text to the provider as `system`; `AgentPromptText` displays that same value. This agent reads the vault and proposes changes for review. |
| Local wiki Compile | `src-tauri/crates/vault-agent/src/llm/agent_turn/compile/model_text.rs` (`system_prompt`) | The app's Compile turn supplies the turn-specific system text for source reading and wiki proposals. This is a separate task from ontology construction. |
| ACP coding agent | `src/features/acp-session/model/runtime-wiring/vault-handoff-prompt.ts` (`vaultHandoffPrompt`) | `acp-client.ts` supplies `_meta.systemPrompt.append` on the Claude adapter path. This augments that agent's own instructions; it does not replace them or establish universal ACP support. |
| External MCP client | `src-tauri/crates/mcp-server/surface/instructions.txt` | The program sends it in the MCP initialization response, as written. The receiving host controls their inclusion and placement in model context. |

The shared meta-model block, the `meta_model` topic of the server's `surface/guides.json`, and the vault
conversation prompt is checked by `tests/contract/mcp/ontology-meta-model.contract.test.ts`.
Prompt parity proves consistent guidance, not semantic correctness or obedience.
Although `buildSystemPrompt` accepts optional owner instructions, the current
`VaultAgentPanel` passes `projectInstructions: null`; its file-name constant
does not establish a working custom-instructions loader.

The public app/website brand is **Ontology Atlas**. The macOS app bundle,
bundle identifier, and DMG assets use the Ontology Atlas identity, while the
repo and MCP package remain under `ontology-atlas`, so product
naming does not imply a backend, Firebase data dependency, or package rename.

Atlas answers graph-database questions by computing the answer in memory when
asked. It keeps no second source of truth. The installed app's derived index
(below) only spares re-reading files that have not changed and makes every
document searchable. `compile_ontology` reads the frontmatter
(the `key: value` block at the top of each `.md` file) and builds one graph file
in memory — the same vault always produces byte-identical output, which is what
"deterministic" means here. `query_ontology` runs its graph operations over that
file, and write tools save confirmed changes back into the markdown.

### Where computation runs (installed app)

The rule for new work: Rust takes every computation whose cost grows with the
vault (reading and parsing notes, the graph, layout, search, validation),
every rule the app and an agent must agree on, and every file access.
TypeScript keeps rendering (canvas 2D, the WebGL2 light layer, three.js
Neural), interaction, UI state, routing and copy. The page reads no
note: Rust holds the open folder (`open-folder`) and answers the screens'
questions about it (`folder-answers`), each at the revision the page draws. A
text that is in no file yet, such as a draft, goes to `read_note_texts`;
`no-vault-parsing.contract.test.ts` refuses a second reader under `src/`. Every screen that
searches the open folder by name (the `⌘K` palette's concept and project rows,
a project page's palette, the map INDEX and realm ledger, the documents tree,
and the near-title check before a create) asks Rust and draws only its answer,
holding the last answer's rows until the next arrives (`use-held-answer.ts`).
The WebView keeps one copy of the Hangul rule for the two callers that are not
folder-sized: the mark inside a row already on screen and the settings list.
`docs/specs/2026-11-29-app-logic-in-rust.md` moved this work to the crates the
MCP server uses and to two new ones, `map-layout` and `name-match`, behind one
typed command surface (`src-tauri/crates/vault-screens/src/open_vault/`), and deleted each TypeScript
copy as it moved (decision
`docs/records/decisions/2026-11-29-app-logic-in-rust-70acd733-6536-4bc6-9547-7b13aa167f38.md`).

Which concept holds each one is decided once, as the folder is read
(`open-folder/src/holders.rs`; the rule is in `docs/ONTOLOGY-ATLAS-SPEC.md` §4), and every other
container's relation carries `listedOnly`: a reader that needs a concept's place skips those and
never chooses among containers itself.

The map's model and every layout (Flat, Hex, Neural, and the branches of an
opened concept) are made in Rust from the folder the app holds. The page names the folder and its revision
(`src/shared/lib/open-vault/view-layout/map-graph.ts`); only while the folder is
still being read does the request carry the concepts and relations read so far.
The world build first asks `open_vault_layout` for the model (`map-model`: which
domain holds each concept, the flows between domains and their order), measures
its title blocks, and then asks for the layout with those blocks and its pins
through one client per window
(`src/shared/lib/open-vault/flat-layout-client.ts`: numbered requests, the
newest wins, one shared reply per picture, so the morph into Flat and the map
never ask twice). `map_model::wire` reads every request and `map-layout` places
it. A save never cancels a layout already asked: the next build waits for it. The previous map stays drawn while Rust works; a
failed or timed-out arrangement keeps it and offers Arrange again. The drag
relaxation stays in TypeScript (`interaction/drag-relaxation/` in
`src/widgets/ontology-map/`, at most 512 concepts), because a drag is answered
within its frame.
Outside the app, the `site-data` program answers the same requests through the
same entry point for the faked app runtime and the unit tests
(`node scripts/packaging/build-site-data.mjs` builds it; the installed app
never runs it).

### Core architecture (planned)

`docs/specs/2026-12-01-atlas-core-architecture.md` is the structure new work
follows: thirteen domains that each own their facts, crates of three kinds
(foundation, rule, service; no service crate depends on another), domains
meeting through a fact, then a composition, then a port, and count and size
budgets for memory and CPU. Its problem definition
(`docs/specs/2026-12-01-atlas-core-problem.md`) and slice plan
(`docs/specs/2026-12-01-atlas-core-slices.md`) order the work; Workshop's agent
terminals come first (decision
`docs/records/decisions/2026-12-01-atlas-core-architecture-b6aa98bb-dbd1-4ab4-9d92-86d7fcd5e2e5.md`).
Of it, the crate kinds and the catalogue below are built; where it and the code
differ, the code is today's truth.

### Crates: three kinds, and the register

Every workspace crate states its kind and its domain in its manifest, under
`[package.metadata.atlas]`, as the architecture's sections 3.1 and 3.2 place it
(decision
`docs/records/decisions/2026-12-01-crate-kinds-and-domains-4ad7e639-a411-4a90-9a51-06a31917f848.md`):

- **foundation**: the only doors to the outside (a file in a granted folder,
  `git`, a store of its own on disk) and the vocabulary every crate shares. It
  depends only on other foundation crates.
- **rule**: pure rules over what foundation hands it, with no state between
  calls; it carries the family's lint file. It depends on foundation crates, and
  on another rule crate only when its manifest states so under `stands_on`.
- **service**: state that lives while the app runs, and the topics that announce
  it. It depends on foundation and rule crates and never on another service
  crate; services meet through a fact, a composition or a port. The first are `machine-facts` and `turn-engine`.
- **program**: the app (`ontology-atlas`) and the tool server (`mcp-server`)
  compose the rest; no program depends on another.

Beside its kind and domain, every crate that is not the app, an area or an owner of the disk
states `stands_on`: the dependencies that reach outside the program (the disk, Git, a runtime, a
thread, the clock), at each step of the way there, and for a rule crate the other rule crates it
takes. `[]` says there is none. The tool server states what it reaches through any of its crates.
The test below fails a crate that states nothing, a dependency that is not stated and a line that
states nothing true; `pnpm review:facts` names each line that joined.

A domain is one of the architecture's fourteen (`vault`, `library`,
`organization`, `connected-source`, `repository`, `hosted-sessions`, `machine`,
`conversations`, `standing-work`, `agent-setup`, `harness`,
`consent-and-settings`, `record`, `shell`) or `shared`, for a crate that serves
every domain and owns none of their facts.

The page calls the app by name through Tauri's `invoke`. The app's one invoke
handler (`src-tauri/src/transports/page.rs`) asks the catalogue of typed
operations first (`Catalogue::dispatch` in `act-door`, over the traits of
`atlas-contract`); a name the catalogue does not hold goes on, unread, to the
list of Tauri commands in `src-tauri/src/lib.rs`, which answers as if nothing
stood before it. A query is answered on the calling thread. A fetch runs on the
blocking pool and answers `deadline-passed` at the deadline it declares, which
covers every read under it. It names what it is about (`Fetch::subject`: for
Running, the repository's path as asked). An operation runs two at once for one
subject and eight in all, so reads that never return cost that name its answers,
and cost the operation's others theirs only once four names hang; one repository
can have three, as the chosen folder, Git's root and the open folder. The second slot helps
only a reader with no lock of its own: while one read hangs, activity, load and
the session list answer `null`, and the field and the file pulse wait. A reader
gives each part a share of its deadline: a late part is unknown in that answer,
which says it is not whole, and is read again after a pause. What Git refuses is
unknown too, and nothing is asked again for it. The page keeps what it showed
through a late read, says that it is old, and asks again after a pause
(`src/shared/lib/work-status/late-read.ts`). A panic in either fails that one call. The page receives the
value alone, or `{ code, class, retry }` as the rejection. `retry` says whether the same call can help
later and is computed from the class in one place, `act-door/src/failure.rs`.
The handler builds the catalogue on the first call, the first moment it holds
the app. The root (`register_operations` in `lib.rs`) names each family, so the
transport names none. The catalogue holds the twelve reads of Running
(`src/operations/` of the crates cut from `work-screen`, and its own
`src/work_status/operations/`, one file each, named after the operation); every other name is still answered by the list, and no name is on
both: a command leaves the list in the commit that adds its operation. When a
call fails, the transport writes one line to the app log with the operation's
name and the failure's code, never what was sent, and stays quiet about that code
until the operation answers again. A development build also logs how long each
fetch took (design:
`docs/architecture/acts.md`, section 2).

The page asks the catalogue through one function,
`src/shared/lib/atlas-client/call.ts`, which never rejects: it answers `ok` with the value or `failed`
with the failure. A failure's `retry` says whether to ask again, and `late-read.ts` acts on it for a
read asked once; for a loop, which keeps its own pace, it only names the state (answered, late or failed). Its names, inputs and answers are typed by
files written from the Rust operations into `src/shared/contract/` and
committed: `work-status.ts` from the app crate, `reading.ts` (known, or why not)
and `failure.ts` from `atlas-contract`, whose `page_types` walks each operation's types in test
builds only and puts the operation's one-sentence summary above its name. A test fails while a file and its types differ, or while the page's
list and the catalogue name different operations, so a renamed Rust field fails
there and then in the page's typecheck. No line of either file is written by hand.
A type that crosses is written with `#[wire(input)]` or `#[wire(output)]`
(`wire-shape`), which writes its serde and TypeScript spelling and does not
compile for a shape the page could misread; the types of Running that crossed
before it stand on a list that only shrinks.

`src-tauri/crates/source-rules/tests/family_boundary.rs` reads kinds, domains
and edges from `cargo metadata`, fails for a crate with no kind or domain and
for every edge its kinds forbid, and writes the register below, which a hand
edit fails.

<!-- register:start: written from cargo metadata and the route trees by `ATLAS_WRITE_REGISTER=1 cargo test --manifest-path src-tauri/Cargo.toml -p source-rules --test family_boundary`; change a manifest or a route, never these lines -->

Crates, by kind, from `[package.metadata.atlas]` in each manifest:

| Crate | Kind | Domain | Folder |
|---|---|---|---|
| `act-door` | foundation | shared | `src-tauri/crates/act-door` |
| `actor-kit` | foundation | shared | `src-tauri/crates/actor-kit` |
| `agent-accounts` | foundation | hosted-sessions | `src-tauri/crates/agent-accounts` |
| `agent-protocol` | foundation | shared | `src-tauri/crates/agent-protocol` |
| `agent-undo` | foundation | record | `src-tauri/crates/agent-undo` |
| `answer-format` | foundation | shared | `src-tauri/crates/answer-format` |
| `atlas-contract` | foundation | shared | `src-tauri/crates/atlas-contract` |
| `command-pool` | foundation | shared | `src-tauri/crates/command-pool` |
| `confined-files` | foundation | vault | `src-tauri/crates/confined-files` |
| `hardened-git` | foundation | repository | `src-tauri/crates/hardened-git` |
| `iso-time` | foundation | shared | `src-tauri/crates/iso-time` |
| `machine-calls` | foundation | machine | `src-tauri/crates/machine-calls` |
| `rfc3339-time` | foundation | shared | `src-tauri/crates/rfc3339-time` |
| `secret-text` | foundation | shared | `src-tauri/crates/secret-text` |
| `session-signals` | foundation | hosted-sessions | `src-tauri/crates/session-signals` |
| `source-rules` | foundation | shared | `src-tauri/crates/source-rules` |
| `started-work` | foundation | hosted-sessions | `src-tauri/crates/started-work` |
| `terminal-host` | foundation | hosted-sessions | `src-tauri/crates/terminal-host` |
| `test-acts` | foundation | shared | `src-tauri/crates/test-acts` |
| `test-folder` | foundation | shared | `src-tauri/crates/test-folder` |
| `test-git-settings` | foundation | shared | `src-tauri/crates/test-git-settings` |
| `vault-document` | foundation | vault | `src-tauri/crates/vault-document` |
| `vault-index` | foundation | vault | `src-tauri/crates/vault-index` |
| `whole-characters` | foundation | shared | `src-tauri/crates/whole-characters` |
| `wire-shape` | foundation | shared | `src-tauri/crates/wire-shape` |
| `agent-file-scan` | rule | harness | `src-tauri/crates/agent-file-scan` |
| `agent-programs` | rule | agent-setup | `src-tauri/crates/agent-programs` |
| `analysis-archive-format` | rule | connected-source | `src-tauri/crates/analysis-archive-format` |
| `automation-flow` | rule | standing-work | `src-tauri/crates/automation-flow` |
| `build-depth` | rule | connected-source | `src-tauri/crates/build-depth` |
| `build-output` | rule | machine | `src-tauri/crates/build-output` |
| `changed-file` | rule | hosted-sessions | `src-tauri/crates/changed-file` |
| `control-tower` | rule | hosted-sessions | `src-tauri/crates/control-tower` |
| `document-absorption` | rule | library | `src-tauri/crates/document-absorption` |
| `folder-answers` | rule | vault | `src-tauri/crates/folder-answers` |
| `folder-projects` | rule | vault | `src-tauri/crates/folder-projects` |
| `folder-views` | rule | vault | `src-tauri/crates/folder-views` |
| `map-analysis-record` | rule | record | `src-tauri/crates/map-analysis-record` |
| `map-layout` | rule | vault | `src-tauri/crates/map-layout` |
| `map-model` | rule | vault | `src-tauri/crates/map-model` |
| `meaning-findings` | rule | connected-source | `src-tauri/crates/meaning-findings` |
| `meaning-transition-record` | rule | record | `src-tauri/crates/meaning-transition-record` |
| `name-match` | rule | vault | `src-tauri/crates/name-match` |
| `ontology-graph` | rule | vault | `src-tauri/crates/ontology-graph` |
| `open-folder` | rule | vault | `src-tauri/crates/open-folder` |
| `organization-documents` | rule | organization | `src-tauri/crates/organization-documents` |
| `project-meaning` | rule | connected-source | `src-tauri/crates/project-meaning` |
| `project-source` | rule | connected-source | `src-tauri/crates/project-source` |
| `raw-source-text` | rule | library | `src-tauri/crates/raw-source-text` |
| `repository-survey` | rule | connected-source | `src-tauri/crates/repository-survey` |
| `saved-constellations` | rule | vault | `src-tauri/crates/saved-constellations` |
| `source-reads` | rule | connected-source | `src-tauri/crates/source-reads` |
| `source-scan` | rule | connected-source | `src-tauri/crates/source-scan` |
| `task-changes` | rule | hosted-sessions | `src-tauri/crates/task-changes` |
| `turn-judge` | rule | conversations | `src-tauri/crates/turn-judge` |
| `vault-edit` | rule | vault | `src-tauri/crates/vault-edit` |
| `vault-records` | rule | vault | `src-tauri/crates/vault-records` |
| `vault-validation` | rule | vault | `src-tauri/crates/vault-validation` |
| `wiki-pages` | rule | library | `src-tauri/crates/wiki-pages` |
| `workaround-count` | rule | connected-source | `src-tauri/crates/workaround-count` |
| `worktree-conflicts` | rule | repository | `src-tauri/crates/worktree-conflicts` |
| `machine-facts` | service | machine | `src-tauri/crates/machine-facts` |
| `tower-watch` | service | hosted-sessions | `src-tauri/crates/tower-watch` |
| `turn-engine` | service | conversations | `src-tauri/crates/turn-engine` |
| `agent-harness` | area | harness | `src-tauri/crates/agent-harness` |
| `agent-hosting` | area | hosted-sessions | `src-tauri/crates/agent-hosting` |
| `agent-setup` | area | hosted-sessions | `src-tauri/crates/agent-setup` |
| `agents-at-work` | area | hosted-sessions | `src-tauri/crates/agents-at-work` |
| `automations` | area | standing-work | `src-tauri/crates/automations` |
| `build-output-clearing` | area | hosted-sessions | `src-tauri/crates/build-output-clearing` |
| `computer-load` | area | hosted-sessions | `src-tauri/crates/computer-load` |
| `connected-code` | area | connected-source | `src-tauri/crates/connected-code` |
| `document-recheck` | area | repository | `src-tauri/crates/document-recheck` |
| `git-calls` | area | repository | `src-tauri/crates/git-calls` |
| `git-history` | area | repository | `src-tauri/crates/git-history` |
| `git-review` | area | repository | `src-tauri/crates/git-review` |
| `granted-vault` | area | vault | `src-tauri/crates/granted-vault` |
| `gray-area` | area | connected-source | `src-tauri/crates/gray-area` |
| `model-calls` | area | consent-and-settings | `src-tauri/crates/model-calls` |
| `session-reading` | area | hosted-sessions | `src-tauri/crates/session-reading` |
| `shown-changes` | area | repository | `src-tauri/crates/shown-changes` |
| `source-library` | area | library | `src-tauri/crates/source-library` |
| `stopped-merge` | area | repository | `src-tauri/crates/stopped-merge` |
| `vault-agent` | area | conversations | `src-tauri/crates/vault-agent` |
| `vault-archives` | area | record | `src-tauri/crates/vault-archives` |
| `vault-screens` | area | vault | `src-tauri/crates/vault-screens` |
| `vault-search` | area | vault | `src-tauri/crates/vault-search` |
| `work-screen` | area | hosted-sessions | `src-tauri/crates/work-screen` |
| `workarounds` | area | connected-source | `src-tauri/crates/workarounds` |
| `worktree-cleanup` | area | hosted-sessions | `src-tauri/crates/worktree-cleanup` |
| `worktree-files` | area | hosted-sessions | `src-tauri/crates/worktree-files` |
| `mcp-server` | program | shared | `src-tauri/crates/mcp-server` |
| `ontology-atlas` | program | shell | `src-tauri` |
| `site-data` | program | vault | `src-tauri/crates/site-data` |

Routes, from `src/app/route-tree.gen.ts` (the app's own tree is `src/app/app-route-tree.gen.ts`):

| Route | Layout | In the app | File |
|---|---|---|---|
| `/` | `_app` | yes | `src/app/routes/$locale/_app/index.tsx` |
| `/$` | `_app` | yes | `src/app/routes/$locale/_app/$.tsx` |
| `/agents` | `_app` | yes | `src/app/routes/$locale/_app/agents.tsx` |
| `/all-projects` | `_app` | yes | `src/app/routes/$locale/_app/all-projects.tsx` |
| `/architecture` | `_app` | yes | `src/app/routes/$locale/_app/architecture.tsx` |
| `/automations` | `_app` | yes | `src/app/routes/$locale/_app/automations.tsx` |
| `/changelog` | `_site` | yes | `src/app/routes/$locale/_site/changelog.tsx` |
| `/changes` | `_app` | yes | `src/app/routes/$locale/_app/changes.tsx` |
| `/deliverables` | `_app` | yes | `src/app/routes/$locale/_app/deliverables.tsx` |
| `/docs` | `_app` | yes | `src/app/routes/$locale/_app/docs.tsx` |
| `/download` | `_site` | no | `src/app/routes/$locale/_site/download.tsx` |
| `/flow` | `_app` | yes | `src/app/routes/$locale/_app/flow.tsx` |
| `/for-you` | `_app` | yes | `src/app/routes/$locale/_app/for-you.tsx` |
| `/git` | `_app` | yes | `src/app/routes/$locale/_app/git.tsx` |
| `/guide` | `_site` | yes | `src/app/routes/$locale/_site/guide/index.tsx` |
| `/guide/[segment]` | `_site` | yes | `src/app/routes/$locale/_site/guide/$segment.tsx` |
| `/library` | `_app` | yes | `src/app/routes/$locale/_app/library.tsx` |
| `/mcp` | `_app` | yes | `src/app/routes/$locale/_app/mcp.tsx` |
| `/measures` | `_app` | yes | `src/app/routes/$locale/_app/measures.tsx` |
| `/ontology` | `_app` | yes | `src/app/routes/$locale/_app/ontology/index.tsx` |
| `/ontology/edit` | `_app` | yes | `src/app/routes/$locale/_app/ontology/edit.tsx` |
| `/ontology/insights` | `_app` | yes | `src/app/routes/$locale/_app/ontology/insights.tsx` |
| `/ontology/studio` | `_app` | yes | `src/app/routes/$locale/_app/ontology/studio.tsx` |
| `/organization` | `_app` | yes | `src/app/routes/$locale/_app/organization.tsx` |
| `/organization-map` | `_app` | yes | `src/app/routes/$locale/_app/organization-map.tsx` |
| `/overview` | `_site` | no | `src/app/routes/$locale/_site/overview.tsx` |
| `/project/fallback` | `_app` | yes | `src/app/routes/$locale/_app/project/fallback.tsx` |
| `/project/new` | `_app` | yes | `src/app/routes/$locale/_app/project/new.tsx` |
| `/projects` | `_app` | yes | `src/app/routes/$locale/_app/projects.tsx` |
| `/teach` | `_app` | yes | `src/app/routes/$locale/_app/teach.tsx` |
| `/today` | `_app` | yes | `src/app/routes/$locale/_app/today.tsx` |
| `/topology` | `_app` | yes | `src/app/routes/$locale/_app/topology.tsx` |
| `/unknowns` | `_app` | yes | `src/app/routes/$locale/_app/unknowns.tsx` |
| `/work-status` | `_app` | yes | `src/app/routes/$locale/_app/work-status.tsx` |

<!-- register:end -->

### Derived index (installed app)

`src-tauri/crates/vault-index` keeps one SQLite file per vault, `search.sqlite`,
under `<OS cache dir>/dev.jinan.ontology-atlas/vault-index/<index format>/<hash
of the canonical vault path>/`, opened only by the app. The index format
(`INDEX_FORMAT`, `location.rs`) is its files' versions joined by `-` (`1001-1-2-4`), so it changes with any of them and a build
of another format keeps its own folder beside this one and neither discards the
other's index; an index a build from before format folders left at
`vault-index/<hash>/`, of this build's versions, is moved in rather than rebuilt. It is a full-text index of
every Markdown file: paths, stamps, and each document's words with their
positions, so a document's text can be pieced back together from it. Anyone
who can read the user account's cache folder can read those words; Settings
says so beside the switch. Every row carries the stamp of the file it came from (modified time, size, and
change time: Unix `ctime`, NTFS and ReFS `ChangeTime`) and is used only while
that stamp still matches; a file
modified within two seconds of its row is compared by SHA-256 instead. The
stamp counts only on a volume whose file system moves the change time on every
write, named by `statfs` or `GetVolumeInformation`: APFS, HFS+, NTFS, ReFS,
ext2/3/4, btrfs, XFS and tmpfs, and only for a file on the root's own device
(Unix device number, Windows volume serial number). Anywhere else (FAT and
exFAT, where macOS reports the modified time as the change time, network and
unknown file systems, and any volume mounted inside the vault) the file is
compared by SHA-256 on each update and each search hit,
which on a 10,000-file exFAT image took a reopen from 23 ms to 575 ms. A
derived index holds only what can be recomputed from vault files: no user state,
edits, approvals or drafts. It lives in the OS cache directory, never in the
vault or Git, is private to the user account, and never leaves the computer;
with it off the app still opens and edits every vault. The crate never
interprets frontmatter; graph queries stay in memory. The app validates the
folder Rust holds with the crates the MCP server runs (`folder-answers`,
"Validation").

The crate decides what it reads: only `.md` files under the canonical vault
root, reached through real folders, never through a symlink or a component
that starts with a dot. It deletes only real folders, never through a link, that
carry its marker file and hold nothing but index file names, each under its
writer lock, and a release build ignores
`OATLAS_INDEX_DIR`. A query is read up to 512 bytes and 16 terms. A folder's
index is deleted when the folder is taken off the app's folder list, when the
folder is gone, or after fourteen days unopened; another format's folder goes
once its `last-opened` stamp is 30 days old (Q53). Delete in Settings, turning
the index off and taking a folder off the list remove that folder's index from
every format's folder and the shared path, or every folder's when none is open;
the sizes Settings shows count them all.

The folder watcher, the slow poll and vault open each start a stamp pass on a
background thread. A schema version that differs in either direction
discards the index and rebuilds it; a damaged file is set aside and
rebuilt while the session continues from the vault files. A pass sends the
folder's status on `vault-index-updated` as it starts, at most every 400 ms
while its progress moves, after it changed rows (`changed`, so an open query
asks again) and when it ends, each only when something moved; a screen reads
`vault_index_status` once and takes the rest from there. The file uses WAL,
so the app and another process can read at the same time. Settings › Privacy ·
data shows the size, deletes the index and can turn it off.

Beside it, `rows.sqlite` holds per file and per producer what a program
computed from that file (`vault-index::rows`). The page neither reads nor
writes it and no command hands the page its rows: the folder is opened in Rust
(`open-folder`), which reads and parses the notes itself, in parallel, and
streams the page its rows; the open folder keeps each note's row under
`open-folder/<hash>` and reads only changed notes. Delete, turning the switch
off and the folder sweep remove the file with the index. Searching is one rule shared by indexing and queries: words of
alphabetic scripts stay whole and lowercased, and Hangul, kana and CJK runs
become overlapping pairs, so a Korean term is found inside a word that carries
a particle. The palette reads only the hit files to show their matching lines.

Search by meaning keeps a third file beside them, `vectors.sqlite`
(`vault-index::vectors`): each Markdown file is split into passages and each
distinct passage text holds one int8 vector, keyed by the text's SHA-256, so a
rename sends nothing again and a stopped build resumes where it was. Like the
index it is derived and rebuildable, never canonical: a search returns only
passages their file still holds, and Delete, switching the index off and the
folder sweep remove it with the index files. Nothing is created until the person
sets it up for a folder; the WebView keeps that choice (the built-in model or a
loopback Ollama model) and whether they stopped the job as a preference and
sends it with every command. The built-in model, bge-m3, is downloaded once from
huggingface.co into the app's data folder and never loads into the app's
process: the app starts its own executable with `--embed-worker` and speaks to
it over a pipe. The app ends the worker two minutes after the last question,
or when a job ends and no question came in that time; the worker also exits
when its stdin closes, and after five idle minutes of its own. The WebView reaches it through `vault_vectors_probe`, `_status`,
`_prepare`, `_stop`, `_warm`, `_search`, `_delete`, `_delete_model` and
`_reveal_model`
(`src-tauri/crates/vault-search/src/vectors/commands.rs`, bridged by
`src/shared/lib/vault-folder/vault-vectors/tauri-vault-vectors.ts`), and follows each folder's
job through the `vault-vectors-status` event.
One store in `src/features/vault-vectors/` keeps each folder's last status for
the Wiki desk; the shell's adapter `src/app/providers/MeaningRunSeat.tsx`
listens to it, words a failure with the desk's own sentence, and copies the
open folder's job into the long-work store (`src/features/work-run/`) as a
`meaning` run beside the checks it holds, so
`work-run` never imports `vault-vectors` and the card and rail ring redraw at
most four times a second.

Beside it, `workaround-weeks/1/<hash>.json` keeps how many workarounds each file
of a folder's past weeks held: paths and counts, no text. It goes with the
folder's row, or two weeks after it was last written. Another build of the app,
or a damaged file, counts the weeks again.

### Agent undo store (installed app)

`src-tauri/crates/agent-undo` keeps, per vault, copies of the user's own files
so an agent's writes can be put back. It lives under the app's data folder
(`agent-undo/<hash of the canonical vault path>/`), uses no Git and is never
read as the ontology. As an ACP turn or an API-key agent's apply starts,
`agent_undo_begin_turn` scans the vault's Markdown and the two binding files
(`.ontology-atlas/project-sources.json`, `project-meaning.json`), re-reading
only files whose stamp moved, and keeps each new version once by SHA-256 in
pack files. When the turn's tools go quiet the app closes a write group
(`agent_undo_close_group`) from the scan's difference; the turn's end closes
the last one. Each close says when a tool that may write began (`AgentWindow`):
a file the disk saw change before that joins no group and is named in the record
as changed by others. One last changed before the scan before (it moved in with
its folder, which leaves its own time alone) is the agent's while a tool worked.
Before the app allows any tool that may write, with no other at work, it closes
once more, so words another program saved until then are what an undo returns to;
a folder whose last scan took over a second is not read this extra time. A group
whose tools worked longer than a few seconds says that a save made meanwhile may be in it.
`agent_undo_undo` puts a group, or the whole conversation, back
through the person's writer, and refuses a group whole when any of its files
no longer holds the bytes the turn left, or when it would delete a file the
page says its editor holds unsaved words for. The refusal names the reason per file:
edited since, changed by a later write of the same conversation, or renamed by
letter case alone on a disk that ignores it. The record says an undo began before
the first file moves, so one cut short by a crash is listed as unfinished and
the next press finishes it. Files that come back are written before files the
turn created are deleted, so a renamed note is never under no name, and each is
read again right before it moves, so another program's save is kept. A quit ends
the open turns first; a crash during a turn loses the undo, never the files, of
what was written since the last closed group. A mark on the disk while a turn is
open (`open-turn.json`) lets the next launch say so: it names the files no group
lists and never records them as the agent's, as anyone may have written them
while the app was closed. The audit and activity logs are
never tracked. One turn is open per vault at a time; a conversation is kept 14
days after its last change, the copies within 1 GiB, and copies only dropped
records named are swept. A record of a larger `format` was written by a newer
Atlas: it is never read, pruned or written over, and every copy name it holds
is kept when the copies are swept. Taking the folder off the app's list deletes the
store. On 20,000 notes (31 MB, release build) the first snapshot took 669 ms
and later ones 56 ms. Tests stop an undo, a snapshot, a sweep and every write
tool at each file operation in turn
(`src-tauri/crates/confined-files/src/fault_points.rs`).

Architecture intent uses a parallel, non-ontology record. A Markdown file with
`architecture_schema: architecture-profile/v1` has no `kind:` and therefore
never becomes a Map node. It declares pattern axes, scoped implementation roles,
path mappings, allowed dependency direction, and reviewed evidence. MCP
`inspect_architecture` derives the usage-qualified
observed import model from the connected source and compare it with that
declaration. Optional `dependency_usages` says which known import usages the
dependency rules govern; missing v1 fields preserve value plus type-only
behaviour, while unclassified usage can never be declared away. Their
`architectureConformance:v1` result is `conforms`, `violated`, or `unknown`;
unsupported languages, incomplete scans, unknown usages, unmapped edges,
unruled edges, and empty roles prevent a false green result. Each conformance
evaluation and app role traversal lazily reuses compiled path patterns only
within that call; paths and classification results are not cached. Compilation
coalesces adjacent directory-wildcard tokens without changing declared pattern
text or the glob dialect. Patterns with overlapping unbounded wildcards use
a UTF-16 state program with one reusable byte buffer per compiled pattern;
ordinary patterns retain the regex path. State-program matching takes
O(path length × program length) work and O(program length) retained working
space, without recursive backtracking or path-result caches. Profiles and
conformance are read by agents through MCP only: the app's Architecture view, which drew them,
was removed on 2026-12-11
(`docs/records/decisions/2026-12-11-harness-drops-architecture-view-f28c5ff9-d23e-4926-b334-d8e71487ee84.md`),
and `?view=architecture` now lands on Context.

In the installed app Harness is four tabs on `?view=` (`docs/specs/2026-12-11-harness-four-tabs.md`)
and, with two or more worktrees, a last one, Conflicts (`conflicts`,
`docs/specs/2026-12-12-harness-conflicts.md`, read through `useHarnessConflicts` in
`src/entities/harness-conflicts/`) and, while a file in `docs/experiments/` declares itself a
record, Experiments after it (`experiments`, `docs/specs/2026-12-20-harness-experiment-records.md`,
read through `useHarnessExperiments` in `src/features/harness-report/`; the commands
`read_harness_experiments` and `read_harness_experiment_text` run the `agent-file-scan` crate's
`experiments` projection over `src-tauri/crates/connected-code/src/harness_source/experiments.rs`, which lists that one
folder and reads only its own `.md` files, refusing links):
Improve (`improve`, below), then one tab per step of the agent's loop
(`docs/records/decisions/2026-11-15-harness-follows-the-agent-loop-c52ae218-e053-4eb6-8d45-84efad283ff1.md`):
Context (`context`: instruction files, rules, skills by directory, subagents, MCP and config files,
ignore files, context hooks), Guardrails (`guardrails`: in the app first Claude Code's settings that
skip asking, resolved in `src-tauri/crates/agent-harness/src/harness_scopes/skip_asking/` and drawn by
`HarnessSkipAsking.tsx`; then permission rules, blocking hooks) and
Checks (`checks`: hooks after an action, check scripts, Git hooks, CI workflows). A plain address
arrives on Improve when it is drawn and has read something (a proposal, or its last check read a
session or a note), and on Context otherwise (`resolveAddressView`, `src/views/architecture/lib/harness-view-state.ts`); a pressed tab writes
`?view=` by replace. `?view=overview`, `?view=guides`, `?view=structure`, `?view=coverage`,
`?view=sensors`, `?view=architecture` and an address with `?role=` or `?stage=` land on Context.
With no connected repository (and, for a map with no project concept, no opened project around it
and no code of its own),
an ungranted one or an unsupported platform no tab bar is drawn and the connect door or stage fills the page. `HarnessPage` owns the header row (the tab bar with
Improve's proposal count in the accent and each section's item count with a warning dot where
something is to fix, the tool chip held across tabs, Where settings live and Read again) and the
tab panel, `[data-testid="harness-scroll"]`, which is the page's one scroller; every tab lays out
its body with `HARNESS_COLUMNS` (`src/views/architecture/ui/harness-frame.ts`): two columns from a
1040px window, the right one 360px and sticky while it fits (`useStickyFit`).
`buildHarnessSetup` (`src/widgets/harness-setup/model/harness-setup.ts`) regroups the
scan and is the only place problems are decided: a missing hook script, or Codex's `AGENTS.md`
over its default limit; `hookEventStep` in `entities/agent-files` is the one hook-event table.
`useHarnessSetupModel` applies the tool chip, and `HarnessSectionView` draws one section tab: its
problems block, one table grouped by kind and the selected row's detail with an 8-line excerpt
and Show all; marks, cause chain and config preview are pure modules in `lib/`.
It reads files only, through the installed app's one read-only scan (`scan_agent_files`: the
`agent-file-scan` crate over `src-tauri/crates/connected-code/src/harness_source/`), which reads only the allowlisted
harness files of the connected repository, or, with no connection record, of the opened project
around the map or the code folder opened as it is, and a refused read is named instead of drawing a shorter list.
The retired `/ontology/insights?tab=harness` address replaces itself with
`/architecture/?view=overview`, keeping the other flags and adding no history entry, and so lands on
Context. The measured/null availability contract, scanner, join, and write
authority remain unchanged; declaration counts, discovered tests, and execution evidence are not merged.

`?view=improve` (Improve, `docs/specs/2026-11-27-harness-self-improvement.md`, records `a5248290`
and `d73dd377`) is app only. `src-tauri/crates/agent-harness/src/harness_improve/` owns all of it: `contract.rs` the
shared types and the one `ConfigFs` door every read under a config home goes through, `analysis/`
session files to ledger rows and findings, `runtime/` the background schedule, the store in the
app data folder (`harness-improve/<SHA-256 of the repository's real path>/`) and the commands,
`memory/` the memory folder and Keep and Undo, whose note text Rust builds from the message
catalogue. The page reaches it through one bridge, `src/shared/lib/harness-improve/`, and one hook,
`useHarnessImprove` in `src/entities/harness-improve/`, which reads again on each
`harness-improve-changed` event, a re-read signal and never a notification. `HarnessPage` reads
the hook once and passes it to `HarnessImproveView`, which draws no header and no scroller of its
own and calls `onNoticeRendered` when its not-checked block has drawn the first-check notice; the
section tabs draw that notice at their top until the first check ends. Three places outside the
view read the same state: the Improve tab's count, the rail's Harness item, which shows the same
count and opens Improve while it is above zero
(`src/widgets/app-nav-rail/model/use-harness-improve-count.ts`), and Settings › Privacy · data ›
Stored on this computer, which holds the history's size, Delete, the background switch and the
retention (`StoredHereSettingsHarness`). The stored switch is off until someone chooses: the
first-check notice rendering is the consent that writes it on, unless the person already turned
it; until then it shows on, as the notice will turn it on, and `settings.json` holds `notAsked`
beside an `enabled` that builds before it read as their default. A notice a build before that
showed, with no settings written, counts as the consent. A consent that could not be written
shows checks off with that reason, and the next notice writes it. A store file of a larger
`schema` was written by a newer Atlas: no write replaces it, and settings of one keep Improve
off. Settings that do not parse are set aside (`confined_files::set_aside`, removed after 30
days) and checks stay off with that reason until the person turns them on, since what they chose
is not known; keys this build does not know are kept on rewrite.

### Workarounds lens and fix worktrees (installed app)

The map's lens over code that puts a problem off instead of fixing it
(`docs/specs/2026-12-19-weeds-lens.md`, [map feature](features/map/README.md#workarounds)).
Opening it is the search param `?lens=workarounds` on `/` and `/topology`,
not a route; the map switches to Flat, the only view that draws it.

| Module | Owns |
|---|---|
| `src-tauri/crates/workaround-count` (rule) | The pure rules: which lines of a TypeScript or JavaScript file are workarounds (`classify`, its shapes as rows of `shapes.json`), which concept or folder owns a file (`attribute`), the places in rank order (`rank`) and whether a fix removed its workaround (`verdict`). Its types are the page's, field for field |
| `src-tauri/crates/workarounds` (area) | `commands`, the Tauri commands (`workarounds_read`, `workarounds_fix_start`, `_list`, `_check_prepare`, `_judge`, `workarounds_map_folder_brief`) and the act `fix_worktree_delete` (`operations/`). `count` reads the checked-out working tree (`git ls-files -co --exclude-standard`), `history` the last first-parent commit of `HEAD` in each of the last 12 weeks (Monday 00:00 local), both through a per-text cache that lives while the app runs. `fix_worktree` makes fix worktrees, its `holdings` reads all that stands only in one and refuses one that cannot be deleted safely, and its `deletion` is the act; `fix_check` the check worktree and the verdict, `fix_start` one press from the worktree to the brief, `briefs` the English first message of each conversation the lens starts |
| `src/shared/lib/workarounds/` | The bridge: `tauri-workarounds.ts` types and calls the commands above |
| `src/entities/workarounds/` | The report hook (the working tree first on a progress channel, then one week at a time) and the fix list from Git |
| `src/widgets/workarounds-lens/` | The lens's surface: the ranked list, a place's inspector, the week strip and replay, and the fix area. It renders and makes no bridge call |
| `src/features/workarounds-fix/` | The fix loop for the app session: start, the fixing conversation, the separate check conversation, the verdict and send back; and the deletion: the question with what is lost, the press, and how it ended |
| `src/views/home/model/workarounds/` | The wiring on the map: the search param, `W`, `1`-`5` and Escape, the marks `OntologyMap` draws through `lensMarks`, and the presses the lens reports |

Counting runs no agent and sends nothing. A fix lives in Git and in the app's
data folder only: the fix's own folder
`<app data>/fix-worktrees/<repo-name>-<hash8>/<branch-leaf>/`, which only
Atlas writes in, holds a worktree `fix-<id>` made from the checked-out commit
on a new branch `atlas/fix-<shape>-<place-slug>` (`-2` and on when taken),
which carries `branch.<branch>.atlas-fix-place`, `atlas-fix-shape` and
`atlas-fix-base` in the repository's `.git/config`. `atlas-fix-starting` stands
beside them until every file is written, so a start that Atlas stopped in is
listed as `startStopped`: nothing checks or commits it, and the page offers to
delete it. What one left before it had a branch, settings and empty folders, is
cleared when fixes are next listed or started. Each check makes a
new worktree `check-<id>` beside it, detached at the base commit. Every place
is a name never used before, made empty by Atlas, so a job a conversation
left running cannot plant a link where Atlas writes next. The agent edits and runs commands there; when the check is
prepared, Atlas ends the fix's conversations and commits their changes on the
branch, staging each changed path itself without following a link (a link is
committed as a link) and leaving agent and tool settings out, with every `git`
on a worktree pinned to its verified records, then reads the fix only from
that commit. The checkout's own status never changes. Git is the fix
list: after a restart a fix is found again from its branch and worktree, and
its verdict, which lives only in memory, reads as not run. A press on Discard,
or on Delete once merged, names what is lost and then ends the fix's
conversations, reads everything once more, and renames these folders to
`deleting-<name>` beside them, so whoever still knew them by name saves nothing
more there. A folder that comes back under the old name stays, with the branch,
and the next question names what is in it. It deletes what it had read, without following a link and while
others may change the repository, then Git's records of the folders, and last
the branch. A file saved meanwhile stays, with the branch. After a stop on the
way the fix is `worktree-gone`: the next question finds the `deleting-` folder,
says so, and deletes the rest. For a worktree moved or deleted by hand only the
branch is offered.
`.claude/rules/local-first.md` promise 3 lists this store; decision
b7cc25f9 records it.

## Surface contract — the app and the website

Decided 2026-07-27 and narrowed 2026-11-27 (`docs/DECISIONS.md`: Atlas opens a
folder only in the installed app); the working rule agents load is
`.claude/rules/surfaces.md`.

**One codebase, one build.** The macOS app is not a port. Tauri loads the very
same Vite bundle into a WebView. Nothing is forked, and nothing should be.
`pnpm build` writes two folders from it: `out/` is the website, with the
public pages prerendered, and `src-tauri/target/desktop-frontend`
(`frontendDist`) is the installed app's. The app folder leaves out what the
website alone serves: the files in `scripts/lib/web/website-only-files.mjs`
(the gateway's screenshots, Open Graph images, `llms*.txt`, the
sitemap and `robots.txt`) and the code of the `/overview` and `/download`
pages, since the app's router is built from
`src/app/app-route-tree.gen.ts`, the route tree generated without those two
files (`vite.config.ts`). Tauri compiles that
folder into the executable, and the updater ships the executable whole, so each
of those megabytes was paid on every install and update. A path the folder
lacks is answered with the root `index.html`, and its router renders the
not-found screen: `/en/download/` in the app is an address no screen owns.
`desktop-frontend-paths.contract.test.ts` holds every route in the list below
to the app's tree unless the app has no way to it.
The macOS shell also owns one Rust-native menu-bar item. It shows who waits, from the
crate `tower-watch` ([`features/menu-bar.md`](features/menu-bar.md)), and opens the existing main
window, Needs you or Work, or quits. It creates no second window, background service, webview
tray permission, or website equivalent. A line's press reaches the page as a pressed install link
does, by the address Rust keeps until the page takes it; no link from outside names such an address.

**Quitting.** The app menu's Quit is Atlas's own item in place of macOS's, which ends the app
without a word to it. It, the menu-bar item's Quit and the window's close button all go through
`src-tauri/src/app_shell/quit.rs`. The page tells Rust whenever it starts or stops holding words
nothing else keeps (`quit_words_held`): text a form on screen has not saved, and words kept in
memory for the app's run (`src/shared/lib/navigation/kept-words.ts`), such as the create-concept
card's. The same message tells what Rust needs once the window is closed (`src/shared/lib/desktop-shell/closed-window.ts`,
`src-tauri/src/app_shell/closed_window.rs`). So a quit with nothing to lose never waits on the page. With words held, Rust sends
`quit-asked`, the page shows the leaving question in the words of quitting, and its answer comes
back by `quit_question_answered`. A page that shows nothing within three seconds, or a second press
while the question stands, quits, so a stuck page never keeps the app open. The update's Restart
asks the same question from the page. The Dock's Quit, a log out and a computer restart reach no
Atlas code before the end, because the windowing library answers no `applicationShouldTerminate`;
they still run the shutdown step.

**One inbound address.** Since 2026-09-07 the installed app registers the
`ontology-atlas://` URL scheme (`tauri-plugin-deep-link`, declared in
`src-tauri/tauri.conf.json` under `plugins.deep-link.desktop.schemes`) so that a
vendor page's "Add to Ontology Atlas" button can reach it. It answers exactly one
grammar — `ontology-atlas://mcp?install=<base64 server config>` — and
`src-tauri/src/app_shell/deep_link.rs` refuses everything else: any other destination, any
query key besides `install`, a payload with a character outside the URL-safe set,
or one over 4 KiB. A refused URL is logged with its reason and dropped; it never
moves the window, and the URL itself is never written to the log. On success the
window is brought forward and Rust keeps the form's address, `/mcp/?tab=connectors&install=…`,
until the page takes it (`take_install_link`), telling a page already up by the
`install-link-waiting` event. The page goes there by its own router
(`src/app/router/InstallLinkArrivals.tsx`, above every screen of a language), so the page
is not loaded again: the folder stays open, a coding agent's conversation goes on, and
an API-key turn on the map ends as it does when the person leaves the map by the rail.
Any open dialog closes first, and the same link pressed again opens its form again. Where a
form holds unsaved text, the move waits for one question (`src/app/router/LeaveQuestion.tsx`,
fed by `src/shared/lib/navigation/unsaved-text.ts`), which every other router move asks too, and
so does choosing another folder.
There `parseMcpInstallLink` pre-fills the
add-connector form and stops: nothing is written, nothing is enabled, and the
person still presses Add. The deep-link plugin is registered immediately after
`tauri-plugin-single-instance`, so a second press while the app is running reaches
the window that exists rather than starting a rival one. The 2026-08-24 council
that rejected this scheme is overturned only for this door; uid addresses, node
addresses and any URL that writes or executes remain out, and
`tests/contract/security/url-scheme-one-door.contract.test.ts` is what keeps them out.

**One page policy for both.** A static host sends no headers, so the production build
carries its Content-Security-Policy as a meta tag in `index.html`
(`src/shared/config/site/web-content-security-policy.ts`): no remote image, connection,
plugin, `<base>` or form target, and scripts from the page's own origin plus the
build's two inline scripts (the boot script, and the root's redirect), each allowed by
the hash the build computes from its text. The app loads the same HTML
under its own policy (`tauri.conf.json`), and both apply there, so the page policy allows
everything the app's does, IPC included, and the two state the same `base-uri` and `form-action`,
which no default covers; `tests/contract/security/web-csp-parity.contract.test.ts`
holds the two together. The window itself loads only the app's own pages, and the dev server's in a
dev build (`src-tauri/src/app_shell/own_pages.rs`): a link to another site opens in the system
browser through `open_external_url`, an exported file is saved through `save_text_file`, the updater downloads in Rust, and an agent program opens its
own sign-in page, so none of them needs the window. `pnpm dev` gets no meta, because refresh needs `eval`.

**What each surface is for.** The app is where the vault lives day to day: the
place a person reads the map, judges it, and connects their AI agents. It is
the only place a folder is opened. The website introduces Atlas and hands over
the app. It serves the **gateway**
(`/` and `/overview`), the download page, the guide and the changelog, all
prerendered, so there is no server and nothing a visitor does is kept. It draws
no map of its own. The
gateway stays because every visitor recorded so far arrived through the web.

Any other address opened in a plain browser answers with one page, "Ontology
Atlas runs in the installed app", with the download page and the way to run
the MCP server from source.
Each app route's HTML carries two faces, the workbench and that page. The boot
script (`src/i18n/boot-script.ts`, inlined by `scripts/vite/atlas-index-html.ts`) runs first in the head
and sets `data-shell="desktop"` on `<html>` when `window.isTauri` is true; CSS
keyed on that mark paints exactly one face, so a plain browser, with scripts or
without, never paints the rail and the app never paints the page meant for
browsers. A browser that kept a remembered folder from the old browser
workbench has its `demo-kv` database deleted at its next visit; the folder on
disk is not touched.

**The app and the website differ in a small set of modules — we call them
bridges — not in the router.** Each bridge is the single file that calls a
desktop-only ability. The canonical roster is the bridge table in
`.claude/rules/surfaces.md`; the ones that shape this document are:

| Bridge | Module | What it does in the app |
|---|---|---|
| Vault absolute path | `src/shared/lib/vault-folder/native-vault/tauri-vault-handle.ts` | Returns an object shaped like a folder handle over native commands, and carries the absolute path |
| Git | `src/shared/lib/git/tauri-git.ts` | Runs Git for the whole repository around the open folder: changes, commits, Fetch, Pull, Push and history |
| Gray-area evidence | `src/shared/lib/project-source/tauri-gray-area.ts`, `src-tauri/crates/gray-area/src/` | Inspects the bound code root |
| Harness source read | `src/shared/lib/project-source/tauri-agent-file-scan.ts`, `src-tauri/crates/agent-harness/src/agent_files/`, `src-tauri/crates/connected-code/src/harness_source/` | Scans the dot directories where a harness lives, in one command |
| Harness Improve | `src/shared/lib/harness-improve/tauri-harness-improve.ts`, `src-tauri/crates/agent-harness/src/harness_improve/` | Checks the connected repository's Claude Code sessions and memory in the background, keeps numbers only, and writes a note only on Keep |
| Keychain | `src/shared/lib/llm-connection/tauri-secrets.ts`, `src-tauri/crates/model-calls/src/secrets.rs` | Keeps API keys in the OS credential store |
| LLM calls | `src/shared/lib/llm-connection/tauri-agent-turn.ts`, `src-tauri/crates/vault-agent/src/llm/agent_turn/` | Rust composes the request, writes the audit line, then sends; the agent's turn and Compile's run in Rust, and the WebView answers its gates and applies held writes by id |
| In-app agent runtime (ACP) | `src/shared/lib/agent-chat/tauri-acp.ts` | Spawns the agent process |
| Connector discovery | `src/shared/lib/connectors/tauri-connectors.ts` | Reads the person's own agent config files; adding one by hand also works |
| Connector secrets | `src/shared/lib/connectors/tauri-connector-secrets.ts` | Keeps a connector token in the keychain |

The gray-area reader is a fixed local read-only MCP client, using only the bundled
executable and a source root resolved from one existing project binding. Native
no-follow handles capture a bounded immutable input: implementation-parent code,
resolver configs, file/directory identities and presence/absence metadata. An
unlinked read-only descriptor carries it to the child; the child receives a
private empty filesystem namespace and cannot independently read the original
source through the import scanner. The server labels this as supplied input,
not a disk observation or meaning acceptance. Native collection/recheck owns
that evidence. Source excerpts are native reads, not an analysis tool call. The
inspector previews that folder before an explicit inspection, then binds the
result to source bytes, complete Markdown bytes, graph identity and the binding.
It exposes no generic tool or command invoker and changes no ontology record.
The MCP program refuses a whole folder when one concept's `uid` is missing, malformed
or shared. The check judges the documents with the same compile first and, if any is
in fault, starts that program on a private copy of the Markdown without them
(`gray-area/src/left_out.rs`, removed when the check ends). The answer, or the refusal,
names each document left out, and the inspector opens it.

A chosen project, domain or capability brings in what it contains, so a capability that
names no code is checked through its elements. The capabilities a changed element belongs
to are read beside it for their sentence, not for their code. A choice whose documents name
no code is refused as `scope_no_code`, one with too many documents or folders as
`scope_limit`.

The history of the connected code folder is read under its own source grant
(`code_paths_last_change` in `document-recheck/src/evidence.rs`); the vault grant covers the documents
alone. `coverage.dates` says whether the two could be compared, and if not why: no Git
repository on one side, or a history that could not be read. `coverage.undated` counts
concepts without a date. A list the reader program did not send is an error, not empty.

Native excerpt selectors preserve literal path components (no normalization of
repeated or dot separators) and retain the source-evidence reader's sensitive-name,
source-type and binary refusal policy. Resolver-only inputs may be bound for
inference without becoming excerpts. Group scope uses O(VE) containment closure
within the 500-node/edge cap; dependency traversal is O(V + E), a two-hop BFS. The inspector uses
the bottom navigation's rem breakpoint for map-sheet clearance, including enlarged
browser text; global map tokens use pixel breakpoints.

The check also asks Git, in `src-tauri/crates/gray-area/src/changed_code.rs`. With the
evidence it reads the last commit of each document and of the code file it names, and
the subject of that commit; a document whose code is newer is a finding. The changed
lines are read by an operation of their own when a finding opens (`gray_area_change`),
from the document's commit or, when the code is another repository, from what its branch
held at the document's time. They pass the guard of the scheduled recheck
(`git_recheck_diffs`): the reader follows the file back through the commits to any
secret-named file its text came from, and searches the diff for the secret files' own
lines. Where the way back cannot tell (a name Git does not find as it was given, a text
missing from this computer), every secret is followed forwards instead. The answer is
lines, none, or `withheld`; of a withheld file the panel shows and sends nothing.

`features/gray-area` owns candidate interpretation and the panel; Home owns selection,
the map path and the conversation. **Send** in the panel sends the exact text on screen
once to the guarded agent, after the evidence was checked again. Home keeps that question
by folder, outside the map (`views/home/model/gray-area/asked-questions.ts`), and seats its
conversation under a key of its own, so it runs while the chat is closed or the person is
on another screen. No new ACP execution mode is enforced: the text asks for an answer
without edits, and the ordinary permissions hold. A draft for the chat is offered only
while a coding agent, a key or a local model could answer there.

Every bridge follows one convention: `getInvoke()` returns `null` when
`isTauri()` is false. Only a test browser without the faked app runtime
(`installDesktopRailRuntime`) or `pnpm dev` ever sees that answer, because a
plain browser never reaches the screens that call a bridge; no screen draws an
explanatory card for it. New desktop abilities attach the same way. They do not
get a website version added later — that is a decision we have made, not a task
waiting in a backlog.

**What "the same data" actually guarantees.** The folder on disk is the single
source of truth. The app opens it through an absolute path, and MCP agents read
the same folder through the filesystem. They cannot end up reading the same
file differently, because one Rust reader (`vault-document`) reads every note for both, and the
repository's scripts, the one other reader, run through the same fixture; the schema is written in exactly one place,
`src-tauri/crates/vault-document/src/schema.rs`. Anything that has to pass
between programs is written **inside the vault** as plain text —
`.ontology-atlas/activity.jsonl`, `map-analysis.jsonl` (the MCP server's
record of each map analysis, counts only, which the map's chip reads) and
`llm-audit.jsonl`. That is the rule this
contract sets: *anything shared between programs lives in the vault folder.*
The derived index is not shared state: it is a cache each program validates
against the files for itself, and deleting it changes no answer. If
two people (or an agent and a person) edit at once,
`patch_concept(expected_revision)` stops the second write from silently erasing the
first: it names the bytes the agent read, and the write is refused when the file
holds others or when none was sent.

Five things are deliberately **not** shared. The "last opened vault" record:
the app keeps it in its own IndexedDB (carrying the folder's absolute path, the counts from its
last read and a small picture of its last map for the first screen, both recomputed from the files
on every read and dropped when the folder leaves the list). The map's last place per folder:
Rust keeps it in `last-places/<format>/last-places.json` in the app's data folder beside the
grants (`src-tauri/crates/granted-vault/src/last_place.rs`), so a build of another format keeps its own; the
`last-places.json` builds before format folders kept is read until this build writes and never
written, and another format's folder goes after 30 days unopened. It is keyed by a SHA-256 of the folder's real path, holding the
map's place keys on the address (`src/shared/lib/navigation/last-place.ts`) and one free camera per
view, at most eight folders. The page sends it 150 ms after a camera gesture, at once on a place
change, and puts it back on the bare map address before the first frame of the next run
(`src/views/root-entry/model/use-last-place-arrival.ts`); `vault_index_forget` deletes it with the
folder's record. It is written by Rust because web storage may not reach disk before Cmd+Q. The commit last seen
on Merged: `merged-looks/<format>/merged-looks.json` beside it (`src-tauri/crates/granted-vault/src/merged_looks.rs`), for at most 64
folders and 16 branches in each, keyed by hashes of the folder and of the repository with its branch, holding the last three
looks as a commit and a time. It is written through the same command, no answer about the map rests on it, and it goes with the folder's
record. API keys: they live in the operating
system's credential store, app only. UI preferences: localStorage, among them
the seat a person sits in for each organization folder, which Today reads
(`ontology-atlas:organization-seat:v1`, one map from a folder's path to a
role). API keys and
personal display settings are not part of the shared model, so they stay out of
the vault.

**Verification is split three ways.** First, app screens are tested once in a
test browser that installs the faked app runtime
(`tests/e2e/desktop-rail-arrival-harness.ts`), and that counts as proof for the
app too, because it is literally the same bundle — the exceptions are font
rendering, scrolling, and the window frame, which still have to be checked in
the installed app. Second, desktop-only abilities are proved *only* in the
installed app. Third, the website has its own test,
`tests/e2e/web-surface-smoke.spec.ts` (the gateway and the download page; the
app-only page on every app route is `gateway/app-address-in-a-browser.spec.ts`), which every whole run of `.github/workflows/e2e.yml`
runs on its own runner, and a planned dispatch runs on a deliberately wider
condition than the rest of the suite — nobody watches the website by hand, so
that test is its only guard.

An address copied from the app shows the app-only page in a plain browser; the
only door from a browser into the app is the `ontology-atlas://` grammar above.
Treat a copied app address as a reference for a person who has the app, not as a
link that works everywhere.

### In-app coding agents over ACP (2026-08-16)

ACP turn observers capture start/completion identity before a later selection
can change the context. The framework-free `src/entities/analysis-record/model/analysis-record.mts`
writes a record's Markdown, and the crate `src-tauri/crates/analysis-archive-format` is its one
reader, for the app (`vault_analyses`) and the MCP server;
`features/acp-session` captures the map conversation's actual full-body
results; `widgets/analysis-workbench` renders the map dock's conversation only,
with the save state of a recorded turn. The native
`src-tauri/crates/vault-archives/src/analysis_append.rs` exclusively appends inside the
captured vault's `.ontology-atlas/analyses/`. MCP reads the same format without compiling it
into ontology nodes. A dated architecture observation is reconstructed
only against its matching profile snapshot. [Contract and boundaries](contracts/analysis-records.md).

The app reads the newest 30 records: `NewestFiles` keeps only that many names of a
folder of any size, and the files are read one at a time. The server reads one
record by its id.

Queued permission requests preserve the JSON-RPC request ID without coercing
numeric and string IDs together. `askPermission`
(`src/features/acp-session/model/permissions/ask-permission.ts`) snapshots the
request, guards and options before waiting, with the originating turn, vault and
generation;
missing or mismatched ontology-write origins are refused. Unstructured user text
is retained as the requested outcome; unrecorded non-goals remain unknown.
A card still waiting is taken down by `refuseOpenAsk`
(`permissions/refuse-open-ask.ts`) and answered with a rejection, never an
option, when its turn ends, the conversation is closed or unmounted, or the
agent process exits; when the person cancels or stops the turn it is answered
`cancelled`, as the protocol requires of `session/cancel`, and so is every
request that arrives afterwards. A queued request whose turn has ended is
refused and never applied without a card.

A reload leaves no card to answer, and no page reattaches to a session, so
Rust ends what would wait or idle forever. `acp_start` records the label of
the window that started each session. The agent's stdout pump records every
request the agent sends before the page sees it, and `acp_send` clears one
once the line answering it is written; `acp_send` also records each
`session/prompt` the page sends before writing it, and the pump clears it when
the agent answers that id. When a window's page starts loading,
`acp::session::page_gone` (`src-tauri/crates/agent-hosting/src/acp/session/ending.rs`) marks that
window's sessions, a fix's included, orphaned on the loading thread, then ends
by process key, off that thread, each one with an unanswered request or no
prompt in flight. An orphaned agent still mid-prompt runs on until it next
asks or answers its last prompt, and either ends it. Each window counts its
page loads: `acp_start` reads the count when it begins, and a session whose
page went while it started is registered orphaned and ended at once. A closed
window has no page to return, so every session it started ends, waiting or
working.
Request ids compare as written: a number never matches a string.

The internal `task-meaning-review` model binds the exact proposal and keeps
historical comparison evidence separate from current decision reuse. Complete
trusted reads distinguish absent values from unavailable ones; shape changes and
removed map entries remain inspectable data. The Home workbench now connects a
bounded fresh pre-prompt vault/source capture and a single-patch comparison
controller. Missing, drifting or incomplete bases remain unavailable; changed
source without an attributed task diff cannot reuse meaning acceptance. Summary,
comparison and full details share the originating request. Meaning acceptance,
execution permission and diagnostic finding review retain separate authority;
missing code, merge and deployment receipts are unknown. Correction rejects the
old request and prepares an editable draft; conversation-local deferral keeps
the permission unresolved until resumed or cancelled.
[Contract and current limits](contracts/task-meaning-review.md).

The app can launch a coding agent the user already installed (Claude Code,
Codex, …) and speak the Agent Client Protocol v1 to it over stdio. It is a
desktop-only ability, so it attaches through the bridge convention above. Both
decision records behind it are in `docs/DECISIONS.md`, dated 2026-08-16.

| Module | Owns |
|---|---|
| `src-tauri/crates/agent-setup/src/` (having an agent program ready, by job: `registry`; `detection` with `command_lookup`, `login_probe`, `search_path`; `launch` with `npx_cache`, `runtime_environment`; `isolation` with `sign_in`, `sign_in_question`, `current_login`, `copied_sign_in`, `keychain`, `login_lock`, `removal`; `install` with `node`, `cli`; `runtime`; `agent_process`; `bounded_command`; `doctor`; `connectors`). It names no conversation | Registry snapshot parsing, runtime detection (`ready` · `cli-missing` · `node-missing` · `uvx-missing` · `binary-missing`), launch resolution, isolated config, Claude's own sign-in and Codex's link to its login file, process-group termination, connection doctor, app-owned Node runtime |
| `src-tauri/crates/agent-hosting/src/acp/clearing.rs` | Remove (`acp_setup_remove`) and Reconnect (`acp_reset_connection`): both hold the runtime's installs, then its conversations, then its sign-in, end the idle ones and call `agent-setup` for the deleting itself |
| `src-tauri/crates/agent-hosting/src/acp/session.rs`, `src-tauri/crates/agent-setup/src/runtime.rs` | The four Tauri commands (`acp_detect_runtimes`, `acp_start`, `acp_send`, `acp_stop`); `acp/session/start.rs` finds, checks and starts the program, `stream.rs` tells the page what it says, and its pipes, its exit and its first download wait on the runtime, so a conversation holds no thread; `acp/session/placement.rs` and `shell_lookup.rs` say where the files of a request lie, for the operation `agent_request_verdict` (`acp/operations/`), whose rule is the crate `turn-judge`; `granted-vault/src/scope.rs` holds the vault-root rejection that also guards a session's working directory |
| `src-tauri/crates/agent-setup/src/agent_process.rs`, `src-tauri/crates/machine-calls/src/process_key.rs` | One process key per session: the agent program's pid with the start time its kernel gives, read from the child when it starts (on macOS also once it has exited and before it is waited for). Stop, the end of a fix and the app's exit end its process group through that key: the start time is read again and nothing is signalled when the number now names another process. On Windows the agent, an agent install and an adapter fetch each start suspended through `agent_process::start` and run only once they are in a job object with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` (`machine-calls/src/job.rs`), kept beside the key in `agent_process.rs`: Stop ends the job and every program in it, a grandchild whose parent has already exited included, and the app's exit closes it; no number is acted on, and ending a key no job was kept for is an error. A Git run with a deadline is held the same way (`git/runner.rs`, through `hardened-git`'s spawn hook), and only a timeout or a stop ends its job. On macOS and Linux the group is then signalled by its number; a group's number passes to no new process while the group has a member, so the one window left is the instructions between the compare and the signal, in which the leader would have to be waited for, every member end and a new process take the number as a group leader. Only the fallback that signals the leader alone goes through a `pidfd` on Linux. Work status lists every session whose folder lies in a worktree (`acpAgents`), and a request shows on the card of the session whose pid it carries |
| `src-tauri/crates/agent-hosting/src/acp/session/fix_scope.rs` | A session `acp_start` opened with a `fixId`: `fix_scope` finds that fix's folders again on every question (its worktree and the check worktree beside it; none once discarded or moved) and judges an edit path inside the one the session started in `allow-inside-fix-worktree`. `agent_start` says how the agent starts so its commands run in its own sandbox, writing only that folder: Claude's sandbox settings, with no settings file read, sent with `session/new` and `session/load` and the `default` mode; `acp_fix_agent_start` hands the screen its part. Codex's `workspace-write` start with `CODEX_CONFIG` in its launch is off (`CODEX_RUNS_WITHOUT_ASKING`) until a run proves its approvals, so Codex, like any other agent, asks for each command. `AcpSessions::end_fix` ends a fix's conversations, process groups included, before its check is prepared or judged and before Discard or Remove. A session started for no fix has no fix scope. Decisions ba95a928 and 4b41d75f |
| `src-tauri/crates/agent-setup/src/acp-registry.json` | The committed registry snapshot, generated by `scripts/registry-snapshots/build-acp-registry.mjs` (`pnpm acp:registry`); icons are fetched at build time into `public/acp-icons/` |
| `src/shared/lib/agent-chat/tauri-acp.ts` | The capability bridge. It never re-implements the permission policy |
| `src/features/acp-session/` | `acp-client.ts` (JSON-RPC framing over the bridge; `permissions/permission-answer.ts` decides which requests the app answers without a card and what is written back) and `use-acp-session.ts` (one session's lifetime; a permission request blocks until the screen answers, and an unanswered one is refused; `connection/open-session.ts` resumes or creates the conversation and raises the permission gate) |
| `src/widgets/acp-chat-panel/` | The existing Home workbench conversation, task-bound meaning review and separate execution permission card; `AcpChatPanelKeeper` in the locale layout renders every panel through a portal, so an answer in flight, and an agent whose command still runs (`work_status_left_running`), outlives the screen that asked for it |
| `src/views/agents/` | The one ACP surface a user can reach today: each agent's page and MCP lanes drawn from pure state tables (`model/agent-paths.ts`; `model/chat-state.ts` for an agent whose chats sign in for themselves) |

Three properties are structural rather than incidental. The registry is a
committed snapshot, so no ACP code path touches the network at runtime. A
launched session runs against an app-owned config directory rather than the
user's global one, which is what makes the permission gate exist at all;
credentials are symlinked, never copied. And the child runs in its own process
group, so quitting the app ends the adapter and everything it spawned.

### The library — three kinds of file in one folder (2026-09-05), one destination (2026-09-06)

`docs/DECISIONS.md`, 2026-09-05: a vault holds three kinds of file and only one is the
graph. The separation is a property of the **walk**, not a filter applied later.

| Kind | Path | Reaches the parser? | Reaches the graph? |
|---|---|---|---|
| Raw source | `sources/**` (not `.md`) | no — the walk records path, size and mtime and never opens it | no |
| Wiki page | `wiki/**.md` | yes, like any Markdown | no — `deriveDocNode` requires `kind:` |
| Ontology node | anywhere, with `kind:` | yes | yes |

- Rust's open (`src-tauri/crates/open-folder`) sends raw sources as their own list, which
  the page's mirror makes `manifest.sources`, a **sibling of `docs`**, so nothing downstream
  can mistake one for a concept. `walk_vault_stamps` in `src-tauri/crates/granted-vault/src/walk.rs` follows
  the same walk rules, and
  `tests/contract/vault-format/vault-walk-rules.contract.test.ts` holds the page's folder
  skips to them.
- The wiki page contract is `docs/ONTOLOGY-ATLAS-SPEC.md` §11. Its machine half is
  `src-tauri/crates/wiki-pages`, which both the app and MCP `validate_wiki` run;
  `src/shared/lib/library/wiki-page-schema.ts` keeps the section names and the page
  template the screens print. `tests/contract/library/wiki-page-schema.contract.test.ts`
  holds the three together.
- `tests/contract/library/library-never-enters-the-graph.contract.test.ts` runs one fixture
  folder through both walkers and the derivation, so neither file kind can become a node
  by accident.
- Local Compile has its own source read, existing-Wiki read and proposal catalogue in
  `src-tauri/crates/vault-agent/src/llm/agent_turn/compile/tools.json`, run by the app. Existing Markdown reaches
  the model as untrusted context, with sequential coverage and a current snapshot
  receipt required for replacement. Raw-source reads alone supply citation provenance.
  `use-local-compile.ts` rechecks consented before text and timestamp before handing the
  selected writes to the existing applier. `LibraryPage` owns the current local work
  view independently of first-run guidance and preserves the previous reader selection
  while the narrow index stands aside. This is separate from ACP agent permissions
  and from the MCP-mirrored ontology tool catalogue.
- `src-tauri/crates/source-library/src/library/` owns the native half, one file per job: hashing
  (`file_hashing.rs`), the native picker (`source_picker.rs`), the record of offered files and
  the check that an offered file is unchanged before it is copied (`source_offer.rs`), the
  file and folder name rules (`discovery_rules.rs`), metadata-only discovery
  (`source_discovery.rs`), dropped files (`dropped.rs`), the import commands
  (`source_import.rs`), one import's placing of each file (`import_run.rs`), where a copy may
  land and which names are taken (`import_destination.rs`), the confined writer
  (`source_copy.rs`), the stop flags and one-copy-per-folder claim (`running_imports.rs`),
  what the last import wrote and its undo (`import_undo.rs`, in memory alone), and Finder reveal
  (`reveal.rs`). It writes nothing outside `<vault>/sources/`, and its
  discovery walk contains no writer.
- **The Wiki and the map's Documents view (2026-12-03).**
  `src/app/library-workspace/` composes `src/views/library/` for the Wiki (its pages, and its
  Sources place reached from the index rather than a tab). `src/app/map-documents-workspace/`
  is `/docs`, the map's Documents view
  (`docs/records/decisions/2026-12-03-map-documents-view-47faf67d-f4ec-4a51-a9f9-e79e197e0387.md`):
  it composes `src/views/docs-vault/` for Concept documents and `LibraryConstellations` for
  Concept sets, owns their switch (`ontologyView=documents|sets`; `view` remains owned by the
  document reader) and a way back to the map. The rail lights Map there
  (`resolveActiveNavDestination`); `isMapCanvasRoute` separates it from the canvas for the map's
  own arrival. `/library/?tab=ontology` and `?tab=collections` replace themselves with `/docs/`
  (`retired-library-tab.ts`), retaining every other query parameter and the fragment. Sets
  remain reachable with zero current nodes. The reader filters every list, search, count, and
  saved working set to explicit authorable kinds; an exact existing non-ontology target stays
  in its bounded Document reader with a way back to the concept documents.
  Only the active view mounts, and no view imports another view. The editor flushes a pending local draft on unmount; explicit
  Save and the existing mtime conflict guard still own file writes. Markdown source
  outlines preserve line anchors used by MCP citations and store no converted copy.
  Rust answers which documents the tree's search keeps
  (`open_vault_name_filter`), so the tree and its result count share one
  answer. `LibrarySection` previews the derived Wiki path and canonical
  section order in a modal before creation; `LibraryWorkActivityStrip` keeps the current
  receipt separate from its dismissible history surface.
- **Rounds (2026-09-17).** `src/entities/library-round/` owns the round record, the
  local-time cadence math, the `.ontology-atlas/rounds.json` store and the
  `rounds-ledger.jsonl` pass ledger (500-line cap), and the map check's two files beside
  them: `map-check-schedule.json`, apart so an older build never meets its kind, and
  `map-check-result.json`, the last finished check. Rust reads the ledger and that check
  (`src-tauri/crates/vault-records/`); the page writes them. `src/features/library-rounds/`
  holds the pure judges: the standing scope (`round-scope.ts`, the decision's table as
  code), the service pass brief, the local consistency pass, and the tick planner.
  `src/views/library/lib/rounds/use-rounds-runner.ts` is the clock and the hands: one
  60-second tick, one pass at a time, local rounds first, a catch-up once after sleep,
  and a headless `useAcpSession` whose `autoDecide` answers every permission request
  from the scope and can now refuse (`{ reject }`). `LibraryRoundsProvider` mounts it
  once in `AppShell`, above every route; Automations only reads the ledger. No Rust
  change: hashing, the watcher and the ACP commands already existed.
- **Automations (2026-09-20).** `src/views/automations/` is the schedule manager and
  `src/app/automations-workspace/` composes it with the one `LibraryRoundsProvider` clock.
  Its Ontology lane registers `kind: "ontology"` read-only ACP review rounds: the runner may
  read `atlas-vault` and source evidence, records a bounded review summary, and refuses every
  ontology/file write and `finalize_project_meaning`. The same lane registers
  `kind: "mapCheck"`, which runs Rust's `run_map_check` with no agent; Changes › To recheck
  (`src/views/change-briefing/`) lists what it found. A recheck run's commit keeps a journal in
  the app data folder (`recheck-pending/`, `src-tauri/crates/document-recheck/src/recheck.rs`) until Git holds it; a
  journal a newer Atlas wrote is left for it and refuses a run here, as does a run that did not
  finish until its rounds put it back, and one that cannot be read is set aside, never deleted
  (removed after 30 days). Its Documents lane opens the existing
  Library round registration and draws the pass ledger (`src/widgets/round-ledger/`). The Automations destination opens on the
  Ontology lane (the map no longer repeats it as a toolbar chip, 2026-09-24); the retired
  `/library/?tab=rounds` address replaces itself with the Documents lane. No scheduler runs while no folder
  with a native root is open.
- `src/entities/library-collection/` owns the compatible `v1` saved-constellation
  schema and UID-based member resolution. The selected vault sidecar is shared by
  Map and Library; MCP mirrors it for read-only recovery. The Map
  candidate carries a separate `mapId` for map focus, while persisted
  `lastKnownPath` keeps the manifest's exact `document.path`
  (for example `capabilities/x.md`) for display only. A saved membership is neither
  an ontology kind nor an edge, and corrupt input is unavailable rather than empty.
- With nothing selected, Sources draws the source progress band
  (`src/views/library/ui/progress/`) over the Sources overview
  (`LibraryPage` mounts `src/widgets/library-sources-overview/` directly) when the
  folder has a source, and the empty folder's start stage when it has none; Wiki
  draws the question desk. Opening a document replaces either and
  gives it back on close. The band derives from the library model alone
  (`deriveSourceProgress`), sends nothing, and its press starts the bounded
  Compile request `useCompileBatch` names. While that request runs, and until the
  person opens anything after it, `WritingRunList` stands in place of both; the run
  is held for the session per folder in `views/library/lib/compile/writing-run.ts`.
- Filed answers retain citations with `unmeasured` source receipts. Passive
  hashing describes current files, not the bytes used by an older answer. App
  writes register with the vault session's existing one-shot self-write ledger,
  so the polling toaster reports external changes without duplicating File's
  success and Undo feedback.
- Retained answer refresh lives in `src/features/library/lib/questions/answer-revision.ts`
  and `answer-revision-store.ts`; `views/library/lib/questions/answer-rewrites.ts` holds
  each folder's running rewrite and waiting drafts for the session. ACP returns a draft, and an explicit save exclusively creates its
  Markdown revision after checking previous text and observed source bytes.
  These observations are separate from source-read provenance. The record and
  concurrency limits are defined in [Retained answers](contracts/retained-answers.md).

- `src-tauri/crates/folder-answers/src/library/` answers the Library from the folder
  Rust holds (`open_vault_library`); `use-library-model.ts` keeps the last answer until
  the next one lands. It keeps source coverage separate from per-page freshness.
  `reviewPages` names stale or unmeasured ordinary Wiki pages even when another write-up
  covers current bytes; reserved answer histories use their separate refresh workflow; Compile target selection and the waiting caption share that
  work. The local Compile reader bounds reads to permitted inventoried wiki paths,
  retains one complete snapshot per turn, and requires contiguous reads before a
  replacement. The consent card exposes both texts and `applyProposal` receives that
  snapshot's mtime. Source receipts hash the complete read buffer, so a later disk
  edit cannot lend its hash to earlier text. This is a local Compile catalogue change, not a public MCP tool
  or an automatic ontology promotion.
- `wiki-retrieval.ts` builds a per-turn lexical index over the Library's existing
  page-text cache, with metadata fallback for unread bodies. Bodies are keyed by
  folder-session identity and page version;
  a same-named page in another folder cannot borrow a prior body's cache entry.
  Shared source identity precedes weighted rare-term overlap; Korean bigrams provide a limited particle
  fallback. `read_source_text` returns three ranked addresses plus coverage and omission
  counts, and charges that payload to the existing vault-character budget. Retrieval
  grants neither a source receipt nor permission to revise. The offline
  `evaluate:wiki` runner uses this index and the production Compile executor, loop,
  review builder and proposal applier against memory-only fixtures; its textual
  omission rubric is not a production gate or a semantic truth assessment.
- `src/features/library/lib/questions/question-desk.ts` ranks bounded local Wiki fact and
  decision leads and source units for the Wiki tab's unselected question desk.
  `LibraryQuestionDesk` retains its in-memory source-unit cache only for the
  current vault and inventoried file version, reports unread and omitted work,
  and opens exact source anchors. `question-desk-brief.ts` passes leads to ACP
  as untrusted context and requests a cited, no-write answer; `LibraryPage`
  disables automatic Wiki approval for Ask turns, while the existing human
  permission path still governs unexpected writes. In the installed app, a
  current claim and its cited original can reach the existing fixed Jev bridge
  only through a blocking exact-payload consent dialog. Its Keychain key and
  audit-before-send contract remain in `src-tauri/crates/vault-agent/src/jev.rs`; the answer is
  advisory and grants no Wiki or ontology authority.
  A separate explicit report request reuses the ACP answer turn and shows its
  actual response as a sectioned unreviewed draft before expandable leads.
  Compact coverage opens full omissions without changing the read contract.
  Report state is tied
  to the query, vault and inventoried listing; stale drafts leave the surface.
  Filing reuses the existing answer validator and concurrent-edit guard. One
  client-side report model feeds a Markdown file (`save_text_file`) and a scoped print
  document for Save as PDF. The main macOS WebView has only the print permission
  needed for that native dialog; neither route adds a backend or accepts Jev advice.

The Library's live-work projection is separate from the persisted graph:
`src/features/library/model/library-work-activity.ts` normalizes structured ACP
and local tool observations into bounded active/completed events. The Library
view owns their lifecycle, the progress band's work line names the current target,
and `src/widgets/library-work-activity/` exposes recent receipts for inspection. No additional store, background service or write
authority is introduced.

## FSD layers

```
src/
├── app/        providers, init code
├── views/      page-level components (1 view per route or group)
├── widgets/    composite UI blocks (ontology-map, drawer, palette, …)
├── features/   single interaction units (form, picker, search, …)
├── entities/   business entities (project, ontology-class, …)
└── shared/     UI primitives, lib helpers, config, types
```

**Import direction**: `app → views → widgets → features → entities → shared`. ESLint blocks the reverse.

The directory layout is enforced by `eslint-plugin-boundaries` in `eslint.config.mjs`.

## Data flow

### Vault graph lifecycle

1. Markdown files are loaded from the vault folder.
2. Each file's frontmatter becomes one **node** (a thing in the model: a
   project, a domain, a capability, or an element), and the lists inside that
   frontmatter become **relations** (typed links between two nodes).
3. `compile_ontology` puts those nodes and relations into one fixed order,
   resolves aliases, collects the problems it found, lists the frontmatter
   arrays it would tidy up, computes a stable `graphHash` (one fingerprint for
   the meaning of the whole graph), and optionally builds query indexes.
4. `query_ontology` serves graph operations such as `neighbors`, `path`,
   `project_scope`, `blast_radius`, `cycles`, `maintenance_plan`,
   `workspace_brief`, and `health`. `agent_brief` accepts an explicit project
   in multi-project vaults and derives a fresh categorical `meaningAssessment`
   for that project; it does not reuse a saved score. First-contact diagnosis
   keeps the full nested validator receipt, including summary freshness. The
   history loader batches immutable revision bodies and reuses them only under
   the same Git HEAD; current Markdown is still read and validated per call.
5. Write tools change the markdown only when someone explicitly calls
   add/patch/relation/rename/merge/delete. Analysis tools such as
   `analyze_repo_structure` and `infer_imports` only propose candidates; they
   never change a file.
6. `finalize_project_meaning` runs after the writes are done. Once the vault
   validates and the project's scope is complete, it saves a versioned record —
   a *receipt* — of the competency answers, tied to the current graph and to
   where the source code came from. Writing that receipt successfully does
   **not** mean the source is still current. Three things stay separate and are
   never added up into one number: whether the structure is complete, whether
   each competency answer has evidence behind it, and whether the source has
   been rechecked. If evidence is missing, out of date, or unresolved, the
   assessment closes in one of the named review/evidence states instead of a
   score.
   Persisted competency Evidence/Paths may use literal `.` for the bound
   repository root. That witness resolves the root itself across app and MCP;
   it never claims a canonical child file or complete source/runtime coverage.

### Dual node identity

Every node carries two names. The `uid` is a lowercase UUIDv4 that never
changes — it is the node's permanent identity. The `slug` is the short readable
name in the file path and the URL, and it can be renamed at any time. The
compiler requires UID validity and uniqueness,
includes UID and merge-owned `merged_uids` in the semantic hash, and exposes
`uidToSlug`, `slugToUid`, and `mergedUidToSlug`. Compiled nodes and agent-facing
node summaries carry both values. Relations, adjacency maps, edge endpoints,
URLs, and canvas IDs remain slug-based; exact MCP identity lookup uses UID, and
an ontology block names a node as `urn:uuid:<uid>`.
Rename/reclassify preserve UID; merge preserves the survivor and absorbs source
identity history. Invalid identity aborts compilation rather than producing a
partial artifact.

### Vault mode (user picked a markdown folder)

`LocalVaultProvider` holds the one vault of the app. Its state lives in a
store read through `useLocalVaultState(...fields)`, which renders a consumer
again only when a field it names changes; its actions come from
`useLocalVaultActions()` and keep their identity while the provider is
mounted. `useLocalVault(...fields)` returns the named fields beside every
action, for code that hands one vault object on to helpers.

1. `useLocalVaultState('status', 'handle', 'manifest')` returns
   `{ status: 'loaded', handle, manifest }`.
2. `useDataSourceMode()` returns `'local'`.
3. `useProjects()` derives projects from `manifest.docs` (filter `kind: project`).
4. `useOntologyInsight()` derives ontology nodes/edges from vault frontmatter.
5. Mutations (`useProjectMutations.updateProject`) write directly to `.md`
   files through the Tauri native vault bridge. `/docs`'s own separate
   local-source tab (browsing a second vault as a documentation source inside
   that page) is a narrower, older feature unrelated to opening your primary
   vault from the map.
6. Ontology block import/export reads the folder the Tauri native picker
   returns, through the `FileSystemDirectoryHandle` shape the bridge implements,
   into one recursive block reader/writer. Import plans conflicts before
   writing; cancelling the native picker has no side effect.
7. The installed shell commits destination content only
   after one local manifest is ready, except the map. While a folder is first read, the build
   reads the project, then `domains/`, `capabilities/` and `elements/`, then the rest; in a
   folder of 400 or more documents, once the read has run 0.2 s, it publishes what has arrived to
   the session's arrival store, at most once a second (each finished subfolder, and quarters of a
   large one only among the first three publishes). The vault value carries only the count,
   `partialTotal`, so a screen that keeps an arriving vault value keeps none of its documents, and
   the store empties once the folder settles. The first part drops the previous folder's manifest
   and handles, and every write is refused until the folder is loaded. Only the map opts in
   (`useArrivingOntologyInsight`, `useArrivingVaultIdentityScope`): it draws documents, never a
   relation-only node, and the INDEX counts the documents read. `useVaultOntology`,
   `useDataSourceMode` and every other destination, check and count wait for the whole manifest,
   which equals a build that publishes nothing. LNB route changes mount against the
   current provider before paint; a true folder switch holds a neutral body until the new manifest
   (on the map, its first part holding a concept) arrives, while a same-vault reread keeps the existing facts and
   publishes no part. The native picker, recent reopen, and cold restore all resolve a project root containing
   Markdown under `atlas/` to that child before building.

The MCP server is independent: it reads the same vault directory through the
filesystem (through the `confined-files` crate), not the WebView bridge. AI agents and the installed app end up with the same view.

### No folder loaded

1. `useLocalVaultState('status')` returns `{ status: 'closed' }`.
2. `useDataSourceMode()` reports the app's own "no folder loaded" state, which
   holds no bundled data.
3. The app is in this state on first run, during a cold restore or a folder
   switch before the manifest arrives, and on the destinations that open without
   a folder (`src/shared/config/destinations.ts`). Each shows its own
   "no folder" screen; none draws a sample.
4. Mutations are blocked with a toast pointing to the folder chooser.

The first run offers only local create/open paths and the workbench rail stays
hidden until a local manifest, or the first part of one, exists. No page of the
website reads a folder or a manifest, so this state exists only in the app (and
in a test browser that installs the faked app runtime). The bundled
`samples/storefront` opens only as the first run's example, inside the app.

## Routes

```
/                          shows a different screen depending on who opens it. A plain browser
                           is sent to /overview, the intro page, with the download.
                           Anyone in the installed
                           app gets the map (or first run). The installed app must never offer
                           "download this app" to someone who is already running it, and the
                           shell chrome and the content always agree on which of the two
/topology                  map + contextual relation editor + change review. Any link labelled
                           "map" or "edit relation" points here, not at /
/architecture              the Harness destination (relabelled from Architecture since
                           2026-09-13; route unchanged). Tabs on ?view=: context,
                           guardrails, checks and improve (app only, with a connected
                           repository; the arrival unless its last check read
                           nothing): context, guardrails and checks — the connected
                           repository's harness in the order of the agent's loop,
                           each artefact by its real name under a tool chip,
                           problems only for a missing hook script or Codex's
                           AGENTS.md over its default limit, and no score, grade
                           or percentage. ?view=overview, ?view=guides,
                           ?view=structure, ?view=coverage, ?view=sensors,
                           ?view=architecture, ?role= and ?stage= land on
                           context. ?view=setup (Harness › Setup, 2026-12-20 to
                           2026-12-21) redirects to /agents with its ?tab=, ?mcp=,
                           ?install= and ?returnTo= (`retired-setup-view.ts`).
                           Never an ontology map
/docs                      the map's Documents view: concept documents (reader, editor,
                           unified palette) and concept sets, with a way back to the map; the
                           rail lights Map. /library/?tab=ontology and ?tab=collections land here
/ontology                  thin redirect → /topology?index=expanded (old tree/ego hub retired, B3)
/ontology/edit             compatibility redirect → /topology contextual workbench
/ontology/studio           compatibility redirect; translates node/mode/edit to /topology
/ontology/insights         compatibility redirect (`beforeLoad`, `retired-address-targets.ts`): tab=harness →
                           /architecture/?view=overview with other flags kept; tab=library →
                           /library/?tab=wiki; review=analysis:<id> or node=<slug> →
                           /topology/?p=<canonical id>; anything else → /topology/
/git                       Git for the repository around the open folder. Opens on Repository
                           (changes, commit, history); ?tab=ontology reads the same history by
                           concept and document. A primary desktop-rail destination
/agents                    coding agents this computer can run — the app launches them and
                           you talk to them here. Fetches Node and the pinned CLI into an
                           app-only folder when they are missing, runs the eight-step
                           connection check, and repairs what it can. Moved out of the
                           settings sheet 2026-08-20 (ledger 90): settings is where you pick
                           values, this is operational work with progress state. The ontology
                           folder stays in settings (a different owning domain). Since
                           2026-09-25 the API Key pane is the page's models tab (?tab=models):
                           local runners by address, Keychain keys, the experimental Jev
                           check and the sent-log count; the settings Agents pane keeps door
                           rows to it and to MCP (2026-10-02).
                           `vault_sent_log` tells the sent log from one pass: five
                           recent rows, the whole count, and how many lines a newer
                           Atlas wrote or nobody can read, each said on the screen.
                           A read that changed, failed or ran out of time is
                           unavailable with Retry, never a part. Keychain presence
                           lookups dispatch off the window event thread. A renderer
                           shares only pending lookups per provider; mutation
                           boundaries detach older reads and completed values are
                           never cached.
                           The app launches the tools. Since 2026-12-09 the Agents tab is
                           one board: a row per agent with its chat and MCP lanes, wires
                           to the folder counting the open ones, the rest on a shelf; the
                           MCP tab folded into it (src/views/mcp/ is gone), and an old
                           ?tab=mcp opens the board focused on the first Connect.
                           Since 2026-12-21 (decision "Agent setup returns to Agents")
                           it is Agent setup on every folder, and the Agents tile of every
                           rail but the example's opens it and nothing else
/mcp                       compatibility redirect → /agents/?tab=mcp (2026-09-17). Its own
                           section rides along as ?mcp=share|connectors, and every other
                           parameter travels unchanged, which is what keeps the installed
                           app's ontology-atlas://mcp?install=… deep link (answered by Rust
                           as /<locale>/mcp/?tab=connectors&install=…) landing on the
                           connectors dialog. Was its own destination from 2026-09-05.
/library                   the Wiki: the project documents gathered into this folder and the
                           wiki pages written from them, in one two-pane document flow
                           whose right pane shows the selected Wiki page or the bounded
                           facts known about a raw source. Concept documents and concept
                           sets moved to /docs on 2026-12-03. Split out of /docs 2026-09-06:
                           gathering documents of any format and reading the ontology's
                           Markdown are different jobs, and five capped lists were
                           competing for one 280px column. With no folder open it is one
                           centred stage naming the two kinds of file and offering the
                           picker
/all-projects              All projects: the projects chosen in one folder side by side as small
                           maps, who waits first (docs/features/all-projects.md). Rust reads one
                           project at a time and hands over what is drawn (`projects_folder_map`).
                           It belongs to no folder: it stands whichever is in front and with none.
/for-you                   Needs you (labelled so since 2026-12-22; earlier For you, Your
                           turn, Needs input): what waits for the person in the open folder, leading the work
                           group of a codebase folder's rail (docs/specs/2026-12-19-for-you-tab.md,
                           decision 5439c250): Atlas agent asks from `chatWaits`, Claude Code
                           sessions from `work_status_agent_sessions` while the page is visible,
                           the documents' kept concepts and questions from `for_you_rows`, and
                           Improve's proposals. It decides nothing; each row opens the screen
                           where it is decided (a question: /changes?view=unverified&line=). Its
                           tile carries the rail's one count of what waits (`for_you_row_count`,
                           the open asks and Improve's proposals). In an organization folder it
                           opens Today with a toast
/unknowns                  compatibility redirect to /changes?view=unverified, Review's
                           Unverified tab (docs/specs/2026-12-19-nav-names-ade.md); other
                           parameters, `line` among them, travel with it, and `g q` opens the
                           same tab
/teach                     where a person teaches the AI a job in an organization folder and has
                           it done (docs/specs/2026-12-24-teach-the-ai-a-job.md). Only an
                           organization folder shows it, first on its rail, and the app's `/`
                           opens it there until a typed document exists; in any other folder
                           the app moves to that folder's map; `work` names the work document a job
                           is started from, and is dropped once the first screen is about none
/today                     the first screen of an organization folder each morning
                           (docs/specs/2026-12-05-organization-today.md): what might break,
                           the open promises by day, what arrived in the last seven days, a
                           few questions to ask and of whom, drafts waiting and sources not
                           yet read, and one field that keeps a typed sentence as a note,
                           all read from `organization_today`. Only an organization folder
                           shows it, after Teach the AI, and the app's `/` opens it there once
                           a typed document exists; in
                           any other folder the address lands where an unknown one does
/organization-map          an organization folder's documents as a graph to touch
                           (docs/specs/2026-12-04-organization-map.md): `organization_map`
                           gives positions and lines, `src/widgets/organization-map/` paints
                           them on the shared camera and pointer core; Find matches titles
                           through `organization_map_find` and the way between two documents
                           comes from `organization_map_ways`; after Today on that rail
/flow                      one process of an organization folder drawn left to right
                           (docs/specs/2026-12-05-organization-flow.md): rows are the seats and
                           units that do its steps, each arrow wears its basis, a decision is
                           a gate on the way out of a step; read from `organization_flow`, Rust
                           decides order, rows, layers, marks and counts; the view makes columns
                           of the layers and sizes lanes, gaps and rows to measured words, once
                           per process, and a resize only spreads the columns.
                           Only an organization folder shows it, after Map; in any other folder
                           the address lands where an unknown one does
/organization              how a customer's organization runs, from the documents under
                           organization/ (docs/specs/2026-12-04-organization-folders.md).
                           Only an organization folder shows it, after Flow on its rail; today it
                           shows the lede and how many documents of each type the folder
                           holds, a stage that opens Sources when it holds none, or the
                           open-a-folder stage with no folder open
/measures                  for each goal of an organization folder, whether its number has
                           moved and how far the comparison can be trusted: the readings as a
                           run chart against the target (docs/specs/2026-12-05-organization-measures.md),
                           read from `organization_measures`. Only an organization folder shows
                           it, after Organization; in any other folder the address lands where
                           an unknown one does
/deliverables              what the engineer sends, drafted by their agent from the
                           organization folder: "Where things stand" (the computed report) and
                           the documents under deliverables/, each line marked with what it
                           rests on (docs/specs/2026-12-04-organization-deliverables.md). Only
                           an organization folder shows it, after Organization; in any other
                           folder the address lands where an unknown one does
/automations               schedules for agent work and the results of their runs
/changes                   Review, what an agent's work left: To review (map parts whose code
                           changed after their documents), Unverified (the lines concept
                           documents mark as not verified, for the person's agent to check
                           against the code and the person to answer; the app's reader
                           `recorded_unknowns` gives the rows and `recorded_unknown_counts`
                           the tab's count) and Merged (what was merged in the connected source
                           repository). `?view=unverified` opens the Unverified tab, and
                           `&line=<slug>:<line>` selects one of its lines on arrival (a For you
                           question), read once and dropped; otherwise the tab chosen last for
                           the folder. With no folder it is Merged alone
/work-status               Work (formerly Monitor, Workshop, Agents, Running; tile and `g w`): on macOS and Linux the
                           tasks handed to agents, each in its own terminal; the sessions at
                           work in the repository, the files they work in, this computer's
                           load and ports, and every worktree
                           (docs/specs/2026-12-24-start-work.md, 2026-12-22-work-monitor.md). `?view=` opens Timeline,
                           Resources or Worktrees, none Sessions; `session=` is the page's own
                           key of the chosen session, never a pid, name or id; `unit=`, `span=`
                           and `at=` hold Timeline's picture. A key from before a restart is
                           dropped. The Git screen links to `?view=worktrees`
/projects                  Domains: the project list (cards); the Map's View menu opens
                           the selected project's page, its domains as a board
/project/new               new project form
/project/fallback          the one project address: ?slug= is project detail (inline edit when
                           a vault is loaded) and &mode=edit the full editor, both read from
                           the query; an address with no slug returns to /projects. The per-slug
                           pages /project/[slug] and /project/[slug]/edit existed only for
                           bundled samples and are removed
/overview                  the website's home and canonical page: what Atlas does, the
                           visitor's download button, the recorded take, FAQ. Website only
/download                  one release's files: a card per platform, every file's full SHA-256
                           and build record, and the commands to check a file on each system,
                           all from the generated release facts. Old /download#faq-style
                           section links forward to /overview. Website only
/guide                     the project guide, several chapters rendering docs/guide/*.md vault
                           docs in English and docs-i18n/guide/<locale>/*.md in ko, ja, zh. Named `guide` and not `docs` because /docs is already the
                           vault workbench (2026-07-30 ledger). Order and slugs live once in
                           src/views/gateway-doc/model/guide-pages.ts
/guide/[segment]           one chapter; static params come from that same registry
/changelog                 renders the composed changelog (frozen history plus change/release fragments), most recent sections only
```

All routes are wrapped under `/[locale]/` (en, ko, ja, zh), the `$locale` segment of the route tree. Chinese is Simplified only, served as `zh` with `<html lang="zh-Hans">`; root `/` sends `zh-Hant`, `zh-TW`, `zh-HK` and `zh-MO` browsers to `/en/`.

Two layout routes own that segment, and the URLs do not show which one a page has,
because a pathless layout adds no segment. `src/app/routes/$locale/_app/route.tsx` is the
workbench: the app shell, vault and agent providers, and the whole message
catalog, which the shell's rail, settings and agent dock read. The gateway
pages, `/overview`, `/download`, `/guide` and `/changelog`, live under
`src/app/routes/$locale/_site/` in the same viewport frame without
the rail, and their provider receives only the message paths in
`src/i18n/gateway-messages.ts`. The prerender serialises those messages into
every public page, so this keeps the workbench's copy out of the public pages'
HTML; `gateway-messages.contract.test.ts` walks those pages' import graph and fails
when the list drifts. A move between the two layouts remounts the providers.
`/` stays a workbench route, since it is the work entry point in the installed
app; in a plain browser the boot script sends it to `/overview` before the body
is parsed. The workbench layout also renders the app-only page (`src/views/app-only`)
beside the workbench in every app route's HTML, marks it `noindex`, and leaves the
choice of face to CSS keyed on `data-shell`.

A screen declares the query it reads as the route's `validateSearch`
(`src/shared/lib/navigation/screen-searches.ts`, or a `*-search.ts` file beside a
screen under `src/app`) and receives the typed value as its `search` prop; the
router parses and writes it as text (`src/shared/lib/navigation/atlas-search.ts`).
Messages arrive one namespace file per chunk (`src/i18n/workbench-catalog.ts`).
On every navigation the app layout route's `beforeLoad` fetches the layout's
namespaces and the matched screen's together, before either renders
(`src/i18n/workbench-namespaces.ts`, kept equal to what each tree reads by
`workbench-namespaces.contract.test.ts`), as the site layout loads its pages' words. The retired addresses answer from `beforeLoad`
(`src/app/routes/-redirects/`).

> Removed in earlier rounds: `/admin/*`, `/review/*`, `/diagnostics/*`,
> `/knowledge/*`. Removed in Round 10: `/login`, `/signup`, `/account`,
> `/reset-password`, `/settings/*`. Removed 2026-11-27: `/project/[slug]` and
> `/project/[slug]/edit`, which existed only for bundled samples.

**Above the destinations the rail carries exactly one thing: the open folder's
identity** (`src/features/vault-switch`, 2026-09-13). It is the only persistent
place in the app that says which folder the data comes from — the shell has no
header, and no destination-specific header can name the folder everywhere — and
pressing it opens the known folders plus a picker. The same list
is the launch chooser: when two or more known folders still exist the cold restore
stops rather than guess, leaving the folder screen to own the launch; a moved or
deleted folder is not counted. Decisions: `docs/DECISIONS.md`, "The folder count
decides the launch", narrowed by
`docs/records/decisions/2026-10-17-launch-counts-present-folders-6805358d-1f74-4d46-a28c-d1940e5cc01e.md`.

The companion game and related personal-record screens are retired. First-run
and Map retain folder/document entry without a game door. Existing personal
localStorage bytes are left untouched; no reader, migration or deletion runs.
`features/agent-activity` owns verified work status and the notification inbox.
Its finite mascot consumes that same feed and appears in the status lane only
for observed read/completion events; it adds no polling or idle simulation.

**One piece of code decides which nav item is active; each screen size shows a
different list of buttons.** A codebase folder's desktop rail shows Map, Harness,
Domains and Wiki, then after a gap Needs you (`/for-you`), Work (`/work-status`), Review and Git, then
after another gap Agents (`/agents`, agent setup) (`DESTINATIONS`, whose `rail` gives each its group and place); each tile names its job in a one-line hint on hover and focus
(`navRail.hints`). The Agents page carries three body
tabs, `agents`, `models` and `mcp`, addressed by `?tab=`. The mobile bottom
bar shows Map, Architecture, Wiki and Projects. The Wiki holds Sources and the pages;
which list shows comes from the open folder's files (`VaultShape`, sent with the folder's counts;
`railDestinationsForVaultShape` for the rail, `destinationsForVaultShape` for the `G` keys,
the shortcut sheet and the bottom bar), never a setting. That codebase rail has no
Automations tile: the page opens by address and by `g u`, with no tile active, and a
scheduled run's ring or count brings the tile back until it settles. Without a folder, a page that
opens without one keeps a rail of Wiki, Work, Review and Agents
(`FOLDER_OPTIONAL_RAIL_DESTINATIONS`). A folder is a codebase folder or an
organization folder: any concept document makes it a codebase folder, and an empty
folder or none shows that rail. A folder with wiki pages, or with
files under `sources/` before any page is written, and no concept shows Wiki, Automations,
Agents and Git, and the app's `/` opens the Wiki. A folder opened with nothing in it keeps the
rail it opened with until the next opening (`useSteadyFolderShape`), so no tile leaves while
someone adds documents. A folder with documents under
`organization/` and no concept is an organization folder: its rail is Teach the AI (`/teach`), Today (`/today`), Map (`/organization-map`), Flow,
Organization, Measures, Deliverables, Git, Agents and Automations, and the app's `/` opens `/today`. While no
document carries one of the seven types, the rail is Teach the AI, Organization, Git and Agents, `/` opens `/teach`,
and the tiles left out keep their addresses and `G` keys; the first typed document brings them at once. A folder change that leaves the person on a screen the new
rail does not draw opens that folder's first screen with a notice (`src/app/providers/FolderScreen.tsx`). Its documents never carry `kind:`, so no code reader, map,
validator finding or concept tool counts them.
`/docs`, the map's Documents view, holds the concept documents and concept sets and resolves
active navigation to Map, while `isMapCanvasRoute` tells the canvas apart for the map's arrival.
Contextual writing stays inside Map, while Agents, MCP and Git keep their narrow-screen
entry points.
Both read the same rules in
`src/shared/lib/navigation/nav-destination.ts`, so every route belongs to exactly one
destination even on a screen size that deliberately hides that button. The
retired
`OperationsNav` and `OntologySubNav` are deleted. `AppSettingsMenu` mounts
through the shell, while `AgentActivityChip` mounts in Topology's contextual map
controls and `AgentActivitySettings` configures that current-work flow; none is
a navigation destination.

## URL contract (query-param + node id grammar)

A URL is how this app shares a view. A copied link, a handoff to an AI agent,
and the browser's back button must all rebuild the same screen, so one node has
to be written the same way everywhere. The **standard way to write a node id is
`<kind>:<slug>`** — the kind in singular, a colon, then the slug, for example
`capability:mcp-server`, `domain:views`, `project:ontology-atlas`. That is the
value carried in `?node=` / `?p=` / `?realm=` and the id used in the text handed
to an agent.

### Query params

| Param | Screen(s) | Meaning | Value shape |
|---|---|---|---|
| `p` | `/`, `/topology` | focused/selected node | canonical `<kind>:<slug>` (bare slug tolerated) |
| `open` | `/`, `/topology` | density-gate expanded parents inside a realm | comma list of node ids |
| `realm` | `/`, `/topology` | "realm" containment-subtree root | canonical `<kind>:<slug>` (bare slug promoted) |
| `mode` | `/`, `/topology` | analysis mode | `overview` \| `focus` \| `path` \| `health` |
| `pathFrom` / `pathTo` (aliases `from` / `to`) | `/`, `/topology` | path source / target | node id |
| `hub` · `c` · `impact` · `pulse` · `index` · `create` | `/`, `/topology` | focused hub · category · impact mode · pulse window · INDEX panel state · legacy create-node intent | see `src/views/home/model/route-state/url-state.ts` |
| `workbench` · `edit` | `/topology` | contextual writer state · optional relation/target | `edit` \| `create`; `edit=<relation>:<targetId>` |
| `recent` · `ask` | `/`, `/topology` | recent-change lens · agent first-words intent | typed parsers in `src/views/home/model/route-state/url-state.ts` |
| `via` | `/docs` | the screen the document was opened from, which its way back returns to; any other marker leads to the map | `topology:<nodeId>`, `review`, `project:<slug>` |
| `lens` | `/`, `/topology` | a lens over the Flat map (installed app) | `workarounds` |
| `constellation` | `/topology` | saved Map task scope or creation intent | stable folder UUID \| `new` |
| `node` | `/ontology` (redirect) | node to focus after redirect → `?p=` | node id (translated by `translateOntologyDeeplinkToTopologyParam`) |
| `node` · `mode` · `edit` | `/ontology/edit`, `/ontology/studio` | legacy write deep link translated to `p/workbench/edit` | canonical and plural-folder node forms tolerated; `mode=create` → `workbench=create` |
| `slug` | `/docs` | vault file to open | vault file path (`ontology/capabilities/foo`), not a node id — file paths are the docs vault's own address space |
| `tab` · `review` · `node` | `/ontology/insights` (redirect) | where a saved Analysis address lands | `tab=harness` → `/architecture/?view=overview`; `tab=library` → `/library/?tab=wiki`; `review=analysis:<nodeId>` or `node=<slug>` → `/topology/?p=<canonical id>`; anything else → `/topology/` |

### One place builds node ids, one place reads them

- **Building a link** (map · popovers · datasheets, all staying in
  the map workbench): `topologyMeaningEditorNodeAddress` and
  `topologyMeaningEditorEdgeAddress` in
  `src/entities/knowledge-graph/lib/ontology-node-address.ts`, which return
  typed `AppAddress` objects rather than text. It normalizes any
  input to canonical via `translateOntologyDeeplinkToTopologyParam`
  (`capabilities/foo` → `capability:foo`; already-canonical / bare /
  evidence-path pass through).
- **Compatibility redirect**: the `/ontology/edit` and `/ontology/studio` routes
  normalize legacy query values in `beforeLoad` and replace the address
  with `/topology?p=...&workbench=edit` or `/topology?workbench=create`.
- **Reading a link**: `parseHomeRouteState` owns `p/workbench/edit`, and
  `parseOntologyMeaningEditParam` parses the relation/target pair. Unknown relation values open no editor rather than guessing.
- **Turning a node id into a docs file path** happens in exactly one place: the
  popover and the datasheet pass the focus model's `sourceSlug` (a path to a
  file in the vault) straight into `docsVaultAddress({ slug })`. `/docs`
  addresses files, not nodes, so its `?slug=` deliberately stays a file path.
- Both the building and the reading side are pinned by `ontology-node-address.test.ts`,
  `translate-ontology-deeplink.test.ts`, and
  `url-state.test.ts`, and `retired-address-targets.test.ts`, which also pins
  the retired Analysis address.

## Build pipeline

```bash
pnpm docs-vault:build      # docs/ontology/*.md → src/entities/docs-vault/data/manifest.json
pnpm docs-vault:check      # verify local materialized docs-vault outputs are fresh
pnpm build                 # Vite: the app folder and the prerendered site (out/)
pnpm vault:validate        # R11+ — frontmatter integrity + graph array drift
pnpm test:vault:validate   # focused validator CLI argument contract
pnpm vault:audit           # dogfood ontology capability/element paths exist in repo
pnpm test:vault:audit      # focused vault audit CLI argument contract
pnpm package:check         # MCP and init package files contract + self-test
pnpm test:contracts        # every contract test, as every change runs them
pnpm vault:migrate --list  # R11 — schema migration runner (dry-run default)
```

The `docs-vault:build` step is automatic via `predev` and `prebuild` npm hooks. `docs-vault:check` also runs in the macOS release workflow, while `vault:validate`, `test:vault:validate`, `vault:audit`, `test:vault:audit`, and `package:check` remain explicit local/release-preflight gates.

## i18n routing contract

- In-app navigation: `Link` from `src/shared/ui/routing/link.tsx` and the router's `useNavigate`,
  both taking a typed address (`AppAddress` in `src/shared/lib/navigation/app-address.ts`) whose
  `$locale` is the screen's language unless `params` names another.
- A screen reads its query from its route (`Route.useSearch()`, typed by `validateSearch`) and
  hands it down as `search`; it writes the query back with `useReplaceSearch`, a router navigation, and
  keeps no state copy of it. Chrome beside a screen reads `useCommittedSearchText`.
- Cross-locale pivot (LocaleSwitch): the router's `buildLocation` for the same screen with another
  `locale` param, `search` and `hash` carried.
- Translation key namespaces: one file per namespace per locale,
  `messages/<locale>/<Namespace>.json` (kept in parity), or in the folder of a feature that can leave
  whole, `src/features/<folder>/messages/<locale>/<id>.json`. `pnpm messages:build`
  composes the ignored `messages/<locale>.json` that tests import; installation, checkout and merge hooks, `predev`, `build`, and
  Vitest's global setup run it.

## Test surface

- **Vitest** (`tests/` + co-located `*.test.ts`) — unit + component
- **Playwright** (`tests/e2e/*.spec.ts`) — visual regression, a11y, navigation, mobile

E2E tests no longer rely on Firebase emulators (R10b removed firebase-tools
and emulator scripts entirely).

## Source-of-truth files

When docs and code disagree, code wins:

- `package.json` — what's installed, what scripts exist
- `vite.config.ts` — the build, the route plugin, the two output folders
- `index.html` and `scripts/vite/atlas-index-html.ts` — the document head, the boot script, the page policy
- `src/app/routes/$locale/_app/route.tsx`, `src/app/routes/$locale/_site/route.tsx` — the providers
- `eslint.config.mjs` — FSD boundary rules

Long-form docs:

- [`AGENTS.md`](../AGENTS.md) — contributor guide (canonical for AI tools)
- [`PRODUCT-DIRECTION.md`](./PRODUCT-DIRECTION.md) — mission
- [`FEATURES.md`](./FEATURES.md) — currently shipping features
- [`DESIGN-SYSTEM.md`](./DESIGN-SYSTEM.md) — design tokens + forbidden patterns
- [`engineering/deployment.md`](./engineering/deployment.md) — the built site folder → static hosting
- [`CHANGELOG.md`](./CHANGELOG.md) — chronological user-visible changes

### Internal meaning transition evidence

The pure shared [transition evidence codec](contracts/meaning-transition-evidence.md)
checks an immutable candidate's supplied decision, revision and per-row facts.
The installed app can retain a validated candidate and its declared
content-addressed artifacts under `.ontology-atlas/meaning-transitions/` through
a bounded, no-follow, exclusive native archive on Unix platforms with stable
vault identity. Windows currently reports this capability unavailable rather
than substituting path identity. Artifacts are published and
read back before the immutable transition record becomes visible; malformed
history members remain reported on their requested page. Each history request
enumerates bounded member names, then opens and validates only that page;
completed membership or record values are not cached.
Archive integrity proves only that the supplied bytes were retained: it does not
authenticate a human decision, verify a writer or check, or grant Git, merge,
deployment, ontology-write, or source-repository authority. Existing analysis
records and ACP execution receipts retain their original authority, and current
ontology Markdown remains the editable canonical meaning.

The archive accepts both the original `atlas-meaning-transition/v1` record and
the additive V2 linked snapshot format. V2 publishes an immediate immutable
meaning-decision snapshot and later appends terminal/readback refinements through
an exact previous-record digest link; it never edits the earlier record or uses
timestamps as proof of ordering.


### Disposable source PR originals

Changes uses `tauri-change-briefing.ts` and `git-history/src/briefing/prs/cache.rs` for app-only historical copies of explicitly read public PR descriptions. `public-pr-copies/copies.json` under app-local data is a bounded, versioned disposable envelope, separate from source transfer receipts and ontology truth. It stores no folder grants, model results or commit bodies. Native restore requires a fresh granted source receipt, current selected remote and local merge/introduction proof; its scope hashes canonical folder and filesystem identity, excluding HEAD. Disk-only restore leaves every selected commit remotely unchecked.

Unix storage uses component-wise no-follow directory handles, private regular files, a bounded record-count/byte reader, a dedicated cross-process lock and atomic replacement. Clear changes a persisted generation so an earlier network read cannot repopulate copies; its command has no caller path or source-grant prerequisite. Unsupported safe storage degrades to session-only fresh reads. The bridge answers "no runtime" outside the app.
