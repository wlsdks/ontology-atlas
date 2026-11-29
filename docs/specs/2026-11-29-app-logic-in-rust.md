---
title: The app moves its vault-size logic to Rust
doc_type: spec
status: draft
area: architecture
date: 2026-11-29
decisions: [70acd733-6536-4bc6-9547-7b13aa167f38]
---

# The app moves its vault-size logic to Rust

**In one minute.** In the installed app, the WebView (the browser engine that draws the app's
screens) still does the heavy work of a large folder: it reads and parses every note, builds the
graph, lays out the map and matches every search keystroke against every concept. At 20,000 files
the map settles after about 12 seconds and a Hangul keystroke can take 92 ms. The same rules are
also written twice, once in TypeScript for the screens and once in Rust for the agent's MCP server,
and the two copies already disagree. After this change:

- Rust, in the app process, owns three things: every computation whose cost grows with the
  folder, every rule the app and an agent must agree on, and every file access. TypeScript keeps
  rendering (canvas 2D, the WebGL2 light layer, three.js Neural), interaction, UI state, routing
  and copy.
- The app links the crates the MCP server already runs, so a screen and an agent read one graph,
  one walk, one validator. Two new pure crates do what no crate does yet: `map-layout` (the map's
  ForceAtlas2 layout, separation and fit passes, written for Atlas) and `name-match` (search by
  name, Hangul included).
- The map looks as it does today: same seeds, same constants, same algorithm, proven against the
  TypeScript layout before that layout is deleted. It settles within 1 s at 20,000 files, off the
  main thread. A search keystroke answers within 5 ms at p95.
- The website keeps its two maps (`/sample` and the `/download` stage). The same Rust code turns
  them into JSON when the site is built, so the site carries no layout code and needs no
  WebAssembly.
- Six slices, ordered by what the person gets back, each deleting its TypeScript copy. They meet
  on one integration branch and reach `main` in one merge.

Words used below. **Vault-size work**: a pass over every note, node, relation or file whose result
does not depend on what is on screen. A pass over a bounded set (one page of 200 rows, the
selected node's neighbours, the marks in view) is not vault-size work. **Revision**: the number
of the folder state Rust holds; it goes up by one for each batch of changes it applies. **Request
number**: a number each layout or search request carries; a newer one of the same kind replaces
an older one. **Golden**: a positions file the TypeScript layout writes before it is deleted, which
the Rust layout is compared against.

## Person and moment

1. **The owner**, 2026-11-29 (translated): "Use your judgment and move everything that belongs in
   Rust to Rust." The app is the product and folders hold thousands to tens of thousands of notes
   (`docs/records/decisions/2026-11-19-derived-vault-index-183a2c12-8614-46f8-958b-b9b214ae43b0.md`).
2. **A developer who already uses coding agents** opens a 20,000-note folder in the app, waits
   about 12 s for the map to stop moving, types a Hangul name into search and sees the list lag
   behind the keys. When they ask their agent how much of the code is mapped, the agent can give a
   different number than the screen.
3. **People and agents who build Atlas** change a rule in one language and miss its twin.

Nothing observed exists of a person other than the owner meeting these delays: Atlas collects
nothing. The figures are the lead's audit of 2026-11-29, not committed; criterion 1 re-measures
them on `main` before any code changes.

## Today

Measured at `origin/main` `afc4cbb28e`.

- **Layout.** The Flat map imports `graphology` and `graphology-layout-forceatlas2`, including its
  unexported internals (`src/widgets/ontology-map/flat-graph/layout.ts:1-8`), runs it per domain
  cluster and per fit pass, up to `TITLE_PASSES` 6 plus `MEMBER_PASSES` 4 times (`:31`, `:40`),
  and cuts iterations for large clusters to keep the pair work of 64 bodies (`:168-171`).
  `separate.ts:17` builds the neighbour lists for separation. The whole build runs on the main
  thread in 8 ms slices (`src/widgets/ontology-map/ui/world/lifecycle/run-steps-sliced.ts:5`,
  called at `use-topology-world-lifecycle.ts:425`), and a failure throws to the route's error
  boundary (`:422-424`). The audit: 5,981 ms CPU at 20,000 files, 196 ms at 2,000; `separate`
  inside the title clearing took 41% of the profile and FA2 `iterate` 39%. The layout needs the
  map area and each domain's measured title block (`flat-graph/flat-graph-shapes.ts:180-186`).
  Dragging runs a second graphology FA2 over the dragged node's neighbourhood
  (`model/layout/force-layout.ts:1-11`); "Dragging a hub makes 1-hop + 2-hop most of the graph"
  (`ui/frame-loop/topology-world-motion-frame-stage.ts:305`). The hex board, the 3D view and
  Neural have layouts of their own (`model/board/hex-board.ts`, `model/tree-view/tree-layout.ts`,
  `model/dome-view/coupling/coupling-cloud.ts`).
- **Search.** One pass over every node per keystroke (`src/widgets/global-search/lib/match.ts:62`,
  `:85`) with the Hangul rule of `src/shared/lib/search-match/hangul-match.ts:151` and the name rule
  of `node-name-match.ts:10`. The audit: median 11.7 to 15.5 ms per keystroke over 20,000 nodes,
  p95 53 ms, max 92 ms (Hangul). No Rust crate matches Hangul by keyboard state.
- **Reading.** The app reads notes in native batches (`src-tauri/src/vault/read.rs:39-41`) and
  parses them in the WebView (`src/entities/docs-vault/lib/local-manifest/md-entry.ts:122`, `:129`);
  the audit measured 48 to 54 µs per file, about 1 s at 20,000. The graph is derived in TypeScript
  (`src/entities/docs-vault/lib/derive-ontology-from-vault.ts`), copying aliases from the Rust
  compiler (`:248`, `:415`). The app crate links `vault-index`, `confined-files`, `project-source`
  and others but not `vault-document` or `ontology-graph` (`src-tauri/Cargo.toml:104-115`).
  WebView steady memory at 20,000 was 396 to 471 MB (`docs/specs/2026-11-20-performance-strategy.md:327`).
- **Standing decisions**, as worded at `afc4cbb28e` (this change rewords both lines).
  `AGENTS.md:20-22`: "Graphology supplies ForceAtlas2 only." Record 183a2c12 and
  `docs/ARCHITECTURE.md:210-213`: parsing, the graph and validation stay in TypeScript and MCP.
  Its dissent said a Rust core "would fork the pure-JavaScript bundle", which ended when the
  server moved to Rust (`docs/records/decisions/2026-11-27-mcp-server-in-rust-6c76a2d9-e080-4b3a-97cc-dd8e2780a7de.md`).
  The performance strategy planned two TypeScript Web Workers (decisions 4 to 6,
  `docs/specs/2026-11-20-performance-strategy.md:51-53`); no `worker/` folder exists under `src/`.
- **Rules written twice, already apart.**
  - Mapping share: TypeScript floors (`src/shared/lib/vault-document/mapping-share.ts:18`); Rust
    rounds half up and caps at 99 while any ability is uncovered
    (`src-tauri/crates/build-depth/src/coverage.rs:225-238`).
  - Note walk, three lists: the app skips dot entries, `node_modules`, folders holding
    `CACHEDIR.TAG`, below depth 12 and past 100,000 entries
    (`src/entities/docs-vault/lib/local-manifest/walk-vault.ts:28-40`, mirrored in
    `src-tauri/src/vault/walk.rs:116-134`); the MCP walk skips dot entries and
    `node_modules`, `out`, `build` and `dist`, with no depth or entry limit and no `CACHEDIR.TAG`
    (`src-tauri/crates/confined-files/src/markdown_walk.rs:14-22`, `:37-48`, `:154`); agent undo
    keeps a third copy (`src-tauri/crates/agent-undo/src/vault_scan.rs:27-30`).
  - Twins that say so in their header: `vault-health.ts:2` ("Browser mirror of the MCP
    `health()`"), `meaning-findings.ts:2` ("Browser copy"), `similar-node-title.ts:3` ("the Rust
    crate cannot be imported into the app bundle"), `wiki-page-schema.ts`, `wiki-folder.ts`,
    `source-units.ts`, `review.ts`, `project-source-receipt.ts`, `architecture-profile.ts`,
    `home-source.ts`; 49 modules, 11,480 lines in all (Inventory).
- **Website.** `/sample` loads the Storefront manifest and derives its graph in the visitor's
  browser (`src/views/sample-map/model/use-sample-map.ts:31-34`), then the map lays it out
  (`ui/SampleMapStage.tsx:70`); the `/download` stage does the same with this repository's vault
  (`src/views/download/lib/stage-graph.ts:13-19`). The site build runs no Rust
  (`.github/workflows/deploy-pages.yml:62`).
- **API-key agent.** The loop runs in TypeScript: rounds capped at 6, 6,000 characters per tool
  reply, 40,000 vault characters per turn (`src/features/vault-agent/model/agent-turn.ts:147-152`),
  provider bodies composed in the WebView (`agent-loop.ts:28-36`). PR #4056, open, moves its tools
  to the bundled MCP server and has Rust log every remembered reply found in a body "whatever the
  WebView declared" (its record `babe4baa`).
- Unknown: the cost of one Tauri invoke and of a 2,000-node JSON message in WKWebView on this
  machine; how much of the audit's search time is matching against rendering.

## Patterns that already worked

- **Revisions and cancellation in a language server**
  ([rust-analyzer guide](https://rust.googlesource.com/rust/+/f095de4bf105e92b035a7cd64c34bcce56b7cb78/src/tools/rust-analyzer/docs/dev/guide.md);
  [salsa RFC 7](https://deploy-preview-353--salsa-rs.netlify.app/rfcs/rfc0007-opinionated-cancelation)).
  When an edit arrives, the running computation is cancelled, the change applied, and the request
  answered on the new state; it "never uses stale data to answer requests". It fails when
  cancellation is so eager that a long job never finishes. Atlas borrows the revision number and
  the cancellation checks inside loops. New here: a request is cancelled only by a newer request of
  its own kind, so typing never restarts the layout.
- **Heavy work in a native helper, the UI only draws** ([VS Code search
  issues](https://github.com/microsoft/vscode/wiki/Search-Issues): search and quick open run
  ripgrep). The editor stays responsive because the scan runs as native code beside it. It failed
  when the helper took every core, which 1.91 answered with a thread limit
  ([v1.91](https://code.visualstudio.com/updates/v1_91)). Atlas borrows native work behind a
  bounded thread pool, inside the app process rather than a child.
- **Layout off the UI thread, run to a stop**
  ([graphology ForceAtlas2](https://graphology.github.io/standard-library/layout-forceatlas2.html)).
  The worker keeps the page responsive while positions arrive. It fails when the layout keeps
  iterating and burns CPU while nobody watches. Atlas borrows the off-thread run and keeps today's
  fixed iteration budgets, so every layout ends and the threads sleep.
- **One engine for the document, a different language for the chrome** (assumption: Figma's
  C++ document core under a TypeScript UI, not read for this spec). One model means one answer;
  the cost is a boundary that must not be crossed per frame. Atlas crosses it per request, never
  per frame.

## Problem and alternatives

The request is the cause. The delays are symptoms of vault-size work in the slowest place the app
has, and the drift is a symptom of one rule in two languages. What breaks for a current user: the
map's first frames come from Rust, so a layout bug now shows as a wrong map instead of a frozen
one; criterion 3 and criterion 8 answer that.

| Way | Value to the person | Cost | Local-first fit | Verdict |
|---|---|---|---|---|
| Status quo, 8 ms slices | Nothing new | 12 s settle, 5.9 s CPU, drift stays | Fine | Lost: the owner asked for the move, and every number above stays |
| TypeScript Web Workers (the 2026-11-20 plan) | No main-thread stall | CPU and battery unchanged, a third copy of each rule, WebView memory grows | Fine | Lost: fixes the stall, not the cost or the drift |
| Rust compiled to WebAssembly in the WebView | One code for app and site | No threads without isolation headers, memory stays in the WebView, a second build target | Fine | Lost: the website no longer opens a folder, so nothing needs it |
| The app asks the MCP program for everything | One process answers app and agent | Every answer crosses two process boundaries; MCP has no binary replies or cancellation | Fine | Lost: the crates already give one answer without one process |
| **Rust in the app process behind one typed command surface** | Map in 1 s, search in 5 ms, one rule | Six slices; the WebView reads results, not files | Fine: nothing leaves the machine | **Chosen** |

Ranked by value returned against cost: (1) the layout, a 12 s wait on every open; (2) search, felt
on every keystroke; (3) reading and the graph build, a second on open and the WebView's memory;
(4) the drifted rules, wrong numbers in front of a person or an agent; (5) the agent loop, where
what leaves the machine is composed in the WebView; (6) the other views and the drag, used less.
The layout comes first because it is the longest wait and its proof (goldens) is the hardest part.

### The boundary

- **One module, one client.** `src-tauri/src/open_vault/` holds the open folder for the window:
  its root, revision, documents (`vault-document`, which keeps frontmatter, issues and link
  targets, not text), compiled graph (`ontology-graph`), name index and last layouts.
  `src/shared/lib/open-vault/` is the only TypeScript that calls it. Request and reply types are
  written once in Rust and generated as TypeScript with `ts-rs` (MIT); a test fails when the
  committed bindings differ from the Rust types.
- **Commands.** `open_vault_start` streams over a Tauri channel
  ([calling the frontend](https://v2.tauri.app/develop/calling-frontend/)): progress, then nodes
  and relations in messages of at most 2,000 nodes, node folders first as today
  (`partial-publisher.ts:1`), then `ready`, then `changed` deltas and findings.
  `open_vault_layout` takes the revision, the view, the area, the measured title blocks, the pins
  and a request number, and replies with raw little-endian `f32` positions in snapshot order
  (8 bytes a node, 160 KB at 20,000). `open_vault_search` takes the revision, the query, the
  filters, a limit of at most 200 and a request number. `open_vault_document` returns one note's
  text when a screen shows it. Errors are codes, as the MCP server's are.
- **Cancellation.** Rust keeps the latest request number per kind. A layout checks it after every
  FA2 iteration and every separation round, a search every 1,024 names; an outdated job returns
  `cancelled` and frees its memory. The WebView drops any reply whose revision or request number
  is older than its own.
- **Incremental updates.** The existing watcher (`src-tauri/src/vault/watch.rs`) hands each
  debounced batch to the open folder: changed files are read again through the document cache,
  the graph is compiled again, the revision goes up once, and a `changed` message carries only the
  added, changed and removed nodes and relations. The next layout pins every domain the batch did
  not touch, as today's remembered positions do (`flat-graph/layout.ts:84-85`).
- **Progressive results.** Lists, search and the index panel work from the first node message;
  the map keeps its wait stage (`mapEntry.mapComing`) until the settled layout arrives and then
  draws it once, with today's arrival glide. No half-settled positions are drawn, so nothing
  jumps.
- **Threads and memory.** Layouts run on a rayon pool of `available_parallelism − 2` threads
  (at least 1, at most 6); search and findings on a separate pool of 2, so a layout never delays
  a keystroke. Commands are `async` and await the pool through a oneshot; no tokio worker runs
  vault-size work. A panic in a job becomes `layout-failed` or `search-failed`. Layout scratch is
  at most 64 bytes a body plus 16 a spring and is freed with the reply; the walk's limit of 100,000
  entries bounds everything else. Idle threads sleep.
- **The look.** Same seeds (`seedUnit` quantised to 1/1024, the golden angle), same constants and
  settings, Barnes-Hut from 800 bodies, the same iteration budgets and fit passes. Trigonometry
  comes from the `libm` crate (MIT or Apache-2.0) and no operation is fused, so a layout is
  byte-identical on macOS, Windows and Linux. Bitwise equality with JavaScript is not the bar,
  because graphology's Barnes-Hut tree and float order are not Rust's; criterion 3's tolerance is.
  The website's maps are laid out at build time for each frame size their page names, with title
  blocks measured from the shipped Pretendard faces by `ttf-parser` (MIT or Apache-2.0); a
  resized window rescales the map instead of arranging it again.
- **The drag.** Dragging is interaction and stays in TypeScript, bounded: a relaxation over at
  most 512 bodies of the dragged node's neighbourhood within 4 ms a frame, the budget of
  `docs/specs/2026-11-20-performance-strategy.md:85`. The settle after release asks Rust for a
  layout with everything else pinned. Graphology leaves `package.json` with slice 6.
- **The agent loop.** Rounds, caps, provider bodies and citation checks move to
  `src-tauri/src/llm/`, where the audit line is written, so the body sent is the body logged. The
  WebView sends the question and the screen context and renders the events; the notices stay copy
  in TypeScript, chosen by code.

### Declared behaviour changes

1. **One walk for the app, the MCP server and undo**, as the lead decided in the walk-rules
   slice (branch `fix/one-walk-rule-for-app-and-agent`, which carries its decision record): one
   rule set in `confined-files` that skips the union of today's lists (dot folders,
   `node_modules`, folders holding `CACHEDIR.TAG`, `out`, `build`, `dist`), with depth 12 and one
   entry budget for all three. The app stops showing notes under `build/`, `dist/` and `out/`;
   agents still do not see them. This spec builds on that rule and does not decide it; reversing
   it belongs to that slice's record.
2. **Mapping share** is Rust's: half up, never 100 while any ability is uncovered; 49.5% reads 50%.
3. **The website's maps** rescale on resize.

Any other difference slice 3 or 4 finds is added here, by name, before its TypeScript copy goes.

## Flow

1. When the person opens a folder, Atlas reads and compiles it in Rust and streams its nodes; the
   lists, the index panel and search answer from the first message.
2. When the folder is ready, the map measures each domain's title block, asks for a layout and
   draws the settled map with today's glide; until then it shows `mapEntry.mapComing`.
3. When the person resizes the window or changes the view, Atlas asks again; the older request is
   cancelled and the drawn map stays until the new one glides in.
4. When the person types in search, each keystroke sends the query with a new request number;
   older ones stop, and the list shows the newest answer, Hangul syllables in progress included.
5. When a note changes on disk, by the person, an editor or an agent, Atlas applies the change,
   moves only the domains it touched and updates counts and search.
6. When a layout fails or a note cannot be read, the map keeps the last drawn map (or its wait
   stage) and shows `mapEntry.arrangeFailed` with `mapEntry.arrangeAgain`; an unreadable note is
   counted in the folder's errors as today (`settingsFolder.folderDocCountIssues`).
7. When the person asks the API-key agent, Rust runs the rounds and sends and logs each body; the
   panel shows each tool row and the answer as they arrive; Stop ends the turn. When the provider
   refuses or a tool reply is an error, the turn ends with today's notice for it and the error row
   stays visible; a write the server refused changes no file.
8. When a visitor opens `/sample`, the page loads one JSON file with the graph and its positions
   and draws it.

## States

| State | Web | macOS app |
|---|---|---|
| Empty | Out of scope — the website opens no folder | Unchanged first run (`firstRun.title`) |
| Loading | `/sample`: `mapEntry.mapComing`, `mapEntry.loadingDetail`; next: the map | Lists fill as nodes arrive; the map shows `mapEntry.mapComing` until its layout; next: browse or search |
| Error | `/sample`: `sampleMap.loadFailed`; next: `sampleMap.retry` | `mapEntry.arrangeFailed` with the code over the last map; next: `mapEntry.arrangeAgain`. Folder gone: `rootEntry.lostVaultMissing` as today |
| Partial | Out of scope — the sample arrives whole | Search answers over the nodes read so far; the map waits for `ready` |
| Stale answer | Out of scope — the website sends no requests | Never shown: a reply older than the revision or request number is dropped |
| Largest measured vault | `/sample`: fixed at 125 concepts | 20,000 files: map within 1 s, search within 5 ms at p95; 50,000 measured and reported |

## Copy

| Key | Where it appears | English |
|---|---|---|
| `mapEntry.arrangeFailed` | Over the map, when a layout fails | The map could not be arranged ({code}). Your files are unchanged. |
| `mapEntry.arrangeAgain` | Button beside it | Arrange again |

`{code}` is the Rust error code. Both keys are in all four `messages/*/mapEntry.json`. No other
string changes; the agent's notices keep their keys.

## Edge cases

- **Zero, one, largest.** No notes: no layout is asked. A project alone: the hub only. 20,000 is
  budgeted; 50,000 is measured and must neither freeze nor crash; over 100,000 entries the walk
  stops as today (`src-tauri/src/vault/walk.rs:110-112`).
- **First run and a cold index.** No stored rows: Rust parses every file; nothing waits on the
  index.
- **Hangul.** Search matches a syllable in progress and initial consonants as today; titles with
  Hangul are measured by the WebView in the app and from the Pretendard faces for the website.
- **A moved, renamed or unreadable folder.** The open folder fails with today's folder errors; a
  root that disappears while open ends the watcher and shows `rootEntry.lostVaultMissing`.
- **Two edits at once.** One debounced batch is one revision; a layout or search asked before it is
  answered once more on the new revision.
- **Offline.** Nothing here uses the network. The agent loop's provider failure keeps its notice.
- **Windows.** Every new crate is pure Rust with paths through `confined-files`; the Windows lane
  runs their tests and the Windows beta is walked by hand (criterion 8).

## Out of scope

- A new renderer, or label admission and painting in Rust: they are drawing, and stay in canvas 2D.
- Raising the layout's iteration budgets for large clusters: a visible change, listed under Later.
- The vault format and the MCP `errorCode` set: fixed by the owner.
- The ACP session protocol and its UI state: Rust already runs the agent process; the screen state
  over it is UI.
- Moving the MCP server's own search to `name-match`: one more agreement, listed under Later.
- Windows memory and frame budgets: no tool measures them yet (`2026-11-20-performance-strategy.md:157`).

## Inventory and slices

A script listed every non-test `.ts` module under `src/` in a `lib/` or `model/` folder or in the
map's non-UI folders: 1,301 modules, 153,473 lines, each with its lines, importers and loops over
whole collections, then classified by rule; lines are file lines, comments included. The script and
its 160 move and duplicate rows are in this spec's pull request description, not committed;
running it lists the rest.

| Slice | Group | Files | Lines | Verdict |
|---|---|---|---|---|
| 1 | Flat layout, its input (dial model, order, placement, containment) and the site's map graph | 18 | 4,132 | Move |
| 2 | Name search, Library and source search | 12 | 1,806 | Move |
| 2 | Near-title check | 1 | 91 | Duplicate |
| 3 | Walk, read, parse; tree, census, degrees, metrics | 35 | 4,883 | Move |
| 3 | Frontmatter parser, graph derivation, project derivation | 4 | 1,391 | Duplicate |
| 4 | Diffs, staleness, wiki and source rules, two folder walks | 20 | 3,811 | Move |
| 4 | Validation, health, findings, edits, review digest, wiki checks, receipts, path and impact queries | 36 | 7,747 | Duplicate |
| 5 | Agent loop, provider adapters, citations | 10 | 1,522 | Move |
| 5 | Agent tools (PR #4056 deletes them) | 8 | 2,251 | Duplicate |
| 6 | Hex, tree and 3D layouts; drag relaxation | 16 | 5,545 | Move |
| — | UI state, view math, copy, native bridges | 1,141 | 120,294 | Stays |

Moving: 111 modules, 21,699 lines. Deleted as duplicates: 49 modules, 11,480 lines. Staying:
1,141 modules, 120,294 lines; many hooks among them shrink when their work moves.

Each slice owns disjoint files, deletes its TypeScript copy and its tests in the same change, and
passes `cargo test` on the macOS, Windows and Linux lanes. In `src-tauri/src/open_vault/`, slice 1
owns `layout.rs` and `pool.rs`, slice 2 `search.rs`, slice 3 `session.rs` and `changes.rs`.
Slices 1, 2 and 5 can run in parallel; 3 follows 1 and 2, because it switches their input from
the WebView's graph to Rust's; 4 follows 3; 5 waits for PR #4056 on `main`; 6 follows 1.

1. **The map settles in Rust.** New `src-tauri/crates/map-layout/`, `src-tauri/src/open_vault/`
   (layout only), `src/shared/lib/open-vault/`; the world build asks for positions; the site build
   writes both bundled maps with a small binary beside the crate, run by `pnpm build:site`
   (`deploy-pages.yml` installs the pinned toolchain). Deletes `flat-graph/{layout,separate,seed,scene}.ts`,
   the dial and `model/layout/` modules listed in the inventory, `run-steps-sliced.ts` and
   `views/sample-map/lib/`. Until slice 3 the request carries the graph as indexes and
   kind bytes. Criteria 2, 3, 4.
2. **Search answers in Rust.** New `src-tauri/crates/name-match/`, `open_vault_search`; deletes
   the matchers and the near-title twin. Criterion 5.
3. **Rust reads and compiles the folder.** The open folder in `open_vault/`; the derived index's
   row producer becomes the Rust parser, named by crate version; lists arrive in the app's
   display order (Korean collation, then code units, `collated-order.ts:1`) through
   `icu_collator` (Unicode-3.0), which `answer-format` already uses with English tables for the
   agent's lists; each surface keeps its order.
   Deletes `local-manifest/`, the parser, the derivations. Criterion 6.
4. **One rule each.** The screens read validation, health, findings, staleness, the walk, the
   mapping share and the wiki checks from the crates; local edits go through `vault-edit`.
   Deletes the 36 twins. Criterion 6.
5. **The agent loop runs beside its log.** New `src-tauri/src/llm/agent_turn/`; deletes
   `agent-loop.ts`, `providers/`, `citation.ts` and `next-step.ts`; the panel renders the events.
   Criterion 7.
6. **Every view and the drag.** Hex, tree, 3D and Neural layouts in `map-layout`; the bounded
   drag step; graphology leaves. Acceptance: each view's first frame at 20,000 within 300 ms of
   its request; no drag frame over 4 ms of main-thread work; `package.json` names no graphology.

## Acceptance criteria

1. **Baseline first.** Given `main` before slice 1, when `pnpm perf:app-open -- --files=2000
   --files=20000 --shape=key --walk=map --walk=search` runs (the search walk is added first, a
   keystroke script of Latin, Hangul syllable-by-syllable and initial consonants), then the pull
   request carries layout settle time and CPU, search p95 and max, WebView and main memory and idle
   CPU for both sizes. Fails if any figure is missing.
2. **Layout.** Given the same run after slice 1 on an M-series Mac, then at 20,000 the settled map
   arrives within 1.0 s of `ready` using at most 1,500 ms of CPU, no frame gap exceeds 50 ms, and
   after settling the app and its WebView average at most 0.5% CPU over 60 s; at 2,000 it arrives
   within 100 ms. New rows `flat-layout-settled`, `flat-layout-cpu` and `idle-cpu` in
   `scripts/perf/budgets.json`.
3. **Same look.** Given goldens written by the TypeScript layout on synth 2,000, synth 20,000 and
   this repository's vault before its deletion, when `cargo test -p map-layout` runs on the three
   lanes, then the 95th-percentile node displacement is at most 0.5% of the layout's diagonal and
   the largest at most 2%, every domain keeps its angular order around the hub, and the output is
   byte-identical on all three. Dark-mode stills of this repository's vault at 1512, before and
   after, are attached to the pull request.
4. **Site maps.** Given `pnpm build:site`, when `/sample` and `/download` load, then they draw from
   the build's JSON (125 concepts on `/sample`), the site bundle holds no layout module or
   graphology, and a build whose sample holds no concept fails (new `tests/e2e/gateway/sample-map-from-build.spec.ts`).
5. **Search.** Given 20,000 nodes and the keystroke script, then from keystroke to rows in the
   WebView p95 is at most 5 ms and the maximum at most 16 ms (`name-search-p95`), and on a corpus of
   2,000 queries captured from the TypeScript matcher, order, score and matched field are equal
   (`src-tauri/crates/name-match/tests/parity.rs`).
6. **One graph, one rule.** Given this repository's vault and synth 20,000, the app's graph hash,
   findings, health, mapping share and note list equal the MCP server's answers
   (`src-tauri/tests/app_agent_agree.rs`); no module under `src/` imports a frontmatter parser
   (`src/shared/lib/open-vault/no-vault-parsing.contract.test.ts`);
   first open at 20,000 loads within 3 s, WebView steady is at most 380 MB and main steady at most
   250 MB, and their sum is below criterion 1's; the inventory script in this spec's pull request,
   run again, lists no move or duplicate row.
7. **Agent loop.** Given a recorded turn against a fixture provider, every body sent equals the
   audit log's hash of it, the caps of 6 rounds, 6,000 and 40,000 characters hold, the panel shows
   the recorded rows, Stop ends the turn within 200 ms, and no tool reply text reaches the WebView
   (`src-tauri/src/llm/agent_turn/tests.rs`, new `tests/e2e/agents/vault-agent-turn-in-rust.spec.ts`).
8. **Recovery.** Given a debug build told to fail one layout, and a note changed while a layout
   runs, then the map keeps its last drawing, shows `mapEntry.arrangeFailed` with the code,
   "Arrange again" succeeds, and no layout of an older revision is ever drawn
   (new `tests/e2e/map/map-arrange-recovery.spec.ts`, `open_vault` cancellation tests). On the Windows beta,
   by hand: synth 2,000 opens, the map settles, a Hangul search answers.

## Risks

1. **The map looks different and the owner rejects it.** Barnes-Hut trees and float order differ
   from graphology's. Answered by goldens and tolerances before any deletion (criterion 3), stills
   for the owner's eye, and the same budgets; a better layout is a later, declared change.
2. **The boundary eats the gain.** A large JSON message or a slow invoke in WKWebView makes a long
   task. Probe in slice 1's first day: time an invoke round trip and a 2,000-node message on the
   perf app; positions travel as bytes, nodes in bounded messages, and search pages hold at most
   200 rows.
3. **Memory moves instead of shrinking, or CPU never rests.** Answered by the per-process rows and
   their sum (criterion 6), the idle row (criterion 2), a document cache that holds no text, and
   pools whose threads sleep when idle.

## Later

1. Raise the layout's iteration budgets for clusters past 64 bodies, a declared change with stills;
   next once criterion 3 holds and the owner looks.
2. The MCP server's `find` and near-title answers use `name-match`; next when an agent's search and
   the palette are compared.
3. Windows memory and frame measurement; next when a Windows footprint tool is chosen.

## Owner question

None. The walk rule (declared change 1) is the lead's decision in its own slice, not this spec's.
The agent loop moves because the body sent
should be composed where it is logged; reverse by keeping slice 5 out of the merge.

## Revisions

- 2026-11-29: first draft.
- 2026-11-29: declared change 1 now points at the lead's walk rule (the union of both skip lists,
  in `confined-files`, decided in the walk-rules slice) instead of deciding the app's rule here;
  the app stops showing notes under `build/`, `dist/` and `out/`.
