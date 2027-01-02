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
- The website keeps its one map, the `/download` stage. The same Rust code turns it into JSON
  when the site is built, so the site carries no layout code and needs no WebAssembly.
- A shared slice 0, merged first, then six slices ordered by what the person gets back, each
  deleting its TypeScript copy. They meet on one integration branch and reach `main` in one merge.
- This spec merges after the walk-rule record `c523326c-af45-45e9-a731-679e9971c8f9` reaches
  `main` (declared change 1).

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
  (`ui/frame-loop/topology-world-motion-frame-stage.ts:305`). The hex board and
  Neural have layouts of their own (`model/board/hex-board.ts`,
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
  WebView steady memory at 20,000 was 396 to 471 MB in three runs on `e33dfb597`, 2026-11-21
  (`docs/specs/2026-11-20-performance-strategy.md:327`); not measured since.
  `vault-document` reads on `rayon::current_num_threads()` and `rayon::in_place_scope`, which is
  rayon's global pool unless the caller enters another
  (`src-tauri/crates/vault-document/src/reader_threads.rs:103`, `:150`). The derived index's rows
  are named by a hash of every file the TypeScript parser loads plus each imported package's
  version (`scripts/lib/row-producer.mjs:1-5`).
- **Scripts.** The inventory below did not scan `scripts/`. Read for this spec: `vault:validate`
  imports the app's `meaning-findings.ts` (`scripts/vault/validate-vault.mjs:24`); the site's
  vault generator imports it too and only warns when the import fails
  (`scripts/docs-vault/generator/vault-scan.mjs:124-135`); `scripts/lib/parse-frontmatter.mjs`
  claims to behave as the TypeScript parser (`:9`); `markdown-fields.mjs:98` keeps an excerpt
  "in sync" with it.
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
  - Note walk, three lists: the app skips hidden names, `node_modules`, folders holding
    `CACHEDIR.TAG`, below depth 12 and past 100,000 files
    (`src/entities/docs-vault/lib/local-manifest/walk-vault.ts:28-40`, mirrored in
    `src-tauri/src/vault/walk.rs:116-134`); the MCP walk skips hidden names and
    `node_modules`, `out`, `build` and `dist`, with no depth or file limit and no `CACHEDIR.TAG`
    (`src-tauri/crates/confined-files/src/markdown_walk.rs:14-22`, `:37-48`, `:154`); agent undo
    keeps a third copy (`src-tauri/crates/agent-undo/src/vault_scan.rs:27-30`).
  - Twins that say so in their header: `vault-health.ts:2` ("Browser mirror of the MCP
    `health()`"), `meaning-findings.ts:2` ("Browser copy"), `similar-node-title.ts:3` ("the Rust
    crate cannot be imported into the app bundle"), `wiki-page-schema.ts`, `wiki-folder.ts`,
    `source-units.ts`, `review.ts`, `project-source-receipt.ts`, `architecture-profile.ts`,
    `home-source.ts`; 49 modules, 11,480 lines in all (Inventory).
- **Website.** `/sample` loads the Storefront manifest and derives its graph in the visitor's
  browser (`src/views/sample-map/model/use-sample-map.ts:31-34`), then the map lays it out
  (`ui/SampleMapStage.tsx:70`). The site build runs no Rust
  (`.github/workflows/deploy-pages.yml:62`).
- **API-key agent.** The loop runs in TypeScript: rounds capped at 6, 6,000 characters per tool
  reply, 40,000 vault characters per turn (`src/features/vault-agent/model/agent-turn.ts:147-152`),
  provider bodies composed in the WebView (`agent-loop.ts:28-36`). Rust already logs the body it
  sends: it hashes that body into the reserved audit line and sends only after the reservation
  (`src-tauri/src/llm/chat.rs:176`, `:180-182`), but the line's scope (nodes, characters, tools)
  is what the WebView declares (`chat.rs:151`, `:168-174`). PR #4056, open, moves its tools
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
| **Rust in the app process behind one typed command surface** | Map in 1 s, search in 5 ms, one rule | Seven slices; the WebView reads results, not files | Fine: nothing leaves the machine | **Chosen** |

Ranked by value returned against cost: (1) the layout, a 12 s wait on every open; (2) search, felt
on every keystroke; (3) reading and the graph build, a second on open and the WebView's memory;
(4) the drifted rules, wrong numbers in front of a person or an agent; (5) the agent loop, whose
audit line records the scope the WebView declares rather than one Rust counted; (6) the other views and the drag, used less.
The layout comes first because it is the longest wait and its proof (goldens) is the hardest part.

### The boundary

- **One crate, one adapter, one client.** The `open-folder` crate, behind its adapter
  `src-tauri/src/open_vault/`, holds the open folder for the window:
  its root, revision, documents (`vault-document`, which keeps frontmatter, issues and link
  targets, not text), compiled graph (`ontology-graph`), name index and last layouts.
  `src/shared/lib/open-vault/` is the only TypeScript that calls it. Request and reply types are
  written once in Rust and generated as TypeScript with `ts-rs` (MIT); a test fails when the
  committed bindings differ from the Rust types.
- **Identity.** Every message carries `(open_id, revision)`: `open_id` names one open of one
  folder in one window. A new open or a closed window cancels the previous open at its next file
  batch, and the WebView drops every message whose `open_id` is not its own.
- **Commands.** `open_vault_start` streams over a Tauri channel
  ([calling the frontend](https://v2.tauri.app/develop/calling-frontend/)): progress, then nodes
  and relations, node folders first as today (`partial-publisher.ts:1`), then `ready`, then
  `changed` deltas and findings. A message holds at most 2,000 nodes and at most 8,000 relations
  or findings; a larger `changed` is split into numbered parts the WebView applies together once
  the last arrives. A watcher batch past `VAULT_CHANGE_MAX_PATHS` (10,000,
  `src-tauri/src/vault/watch.rs:16`, `:143`) is not sent as a delta: Rust sends `reset` and
  streams the folder again under a new revision.
  `open_vault_layout` takes the revision, the view, the area, the measured title blocks, the pins
  and a request number, and replies with raw little-endian `f32` positions in snapshot order
  (8 bytes a node, 160 KB at 20,000). `open_vault_search` takes the revision, the query, the
  filters, a limit of at most 200 and a request number. Body search reads the derived index
  (`search.sqlite`) and returns at most 200 snippets. `read_vault_text_file` takes a vault-relative
  path, resolves it through `confined-files` against a granted root, and returns one note's text
  when a screen shows it; it refuses a path outside the root, a link leading out of it, and a note
  over 32 MiB. Errors are codes, as the MCP server's are.
- **Cancellation.** Rust keeps the latest request number per kind. A layout checks it after every
  FA2 iteration and every separation round, a search every 1,024 names; an outdated job returns
  `cancelled` and frees its memory. A `changed` batch never cancels a running layout: Rust
  finishes it, lays out again only the domains the batch touched, on the newest revision with the
  rest pinned, and replies once. The WebView drops any reply whose revision or request number is
  older than its own.
- **Incremental updates.** The existing watcher (`src-tauri/src/vault/watch.rs`) hands each
  debounced batch to the open folder: changed files are read again through the document cache,
  the graph is compiled again, the revision goes up once, and a `changed` message carries only the
  added, changed and removed nodes and relations. The next layout pins every domain the batch did
  not touch, as today's remembered positions do (`flat-graph/layout.ts:84-85`).
- **Progressive results.** Lists, search and the index panel work from the first node message;
  the map keeps its wait stage (`mapEntry.mapComing`) until the settled layout arrives and then
  draws it once, with today's arrival glide. No half-settled positions are drawn, so nothing
  jumps.
- **Threads and memory.** Three pools, none of them rayon's global pool: layouts on
  `available_parallelism − 2` threads (at least 1, at most 16, and 6 while the folder is still
  being read, so a part of it is not drawn just before the whole); search and findings on 2, so a
  layout never delays a keystroke; reading and compiling on 3, the reader's own count
  (`reader_threads.rs:31`), entered through `install` so `vault-document`'s scope runs there.
  Commands are `async` and await the pool through a oneshot; no tokio worker runs vault-size
  work. Every job runs inside `catch_unwind`; a panic becomes `layout-failed`, `search-failed` or
  `read-failed` and the app keeps running. Layout scratch is at most 64 bytes a body plus 16 a
  spring and is freed with the reply; the walk's limit of 100,000 files bounds everything else.
  Idle threads sleep.
- **The look.** Same seeds (`seedUnit` quantised to 1/1024, the golden angle), same constants and
  settings, Barnes-Hut from 800 bodies, the same iteration budgets and fit passes. Every
  transcendental function comes from the `libm` crate (MIT or Apache-2.0), no operation is fused,
  and no float sum is reduced in parallel, so a layout is byte-identical on macOS, Windows and
  Linux and with any pool size. Bitwise equality with JavaScript is not the bar, because
  graphology's Barnes-Hut tree and float order are not Rust's; criterion 3's tolerance is.
  The website's maps are laid out at build time for every locale by every frame size their page
  names, with title font sizes read from the tokens in `app/styles/` and title blocks measured
  from the shipped Pretendard faces by `ttf-parser` (MIT or Apache-2.0); a resized window rescales
  the map instead of arranging it again.
- **The drag.** Dragging is interaction and stays in TypeScript, bounded: a relaxation over at
  most 512 bodies of the dragged node's neighbourhood within 4 ms a frame, the budget of
  `docs/specs/2026-11-20-performance-strategy.md:85`. The settle after release asks Rust for a
  layout with everything else pinned. Graphology leaves `package.json` with slice 6.
- **The agent loop.** Rounds, caps, provider bodies and citation checks move to
  `src-tauri/src/llm/`. Rust already logs the body it sends; what changes is the line's scope:
  Rust counts `vault_chars`, `prompt_chars`, `nodes` and `tools` from the body it composed, and
  the WebView declares nothing. The WebView sends the question and the screen context and renders
  the events; the notices stay copy in TypeScript, chosen by code.
- **Edits and the reservation.** The editor's save calls only `vault-edit`'s `edit_frontmatter`,
  `replace_body` and `new_file` (`src-tauri/crates/vault-edit/src/document_edit.rs:90`, `:100`,
  `:120`). The `human_decides` reservation stays on the MCP write path only, so a person saves a
  reserved note from the editor as today, and no agent path reaches the editor's command.

### Declared behaviour changes

1. **One walk**, decided in record `c523326c-af45-45e9-a731-679e9971c8f9`; this spec merges after
   that record reaches `main`. The walk skips hidden names, `node_modules`, `out`, `build`, `dist`
   and folders holding `CACHEDIR.TAG`. It enters 12 folders deep and lists at most 100,000 files.
   It is one rule, in `confined-files`, for the app, the MCP server, undo and the search index. A
   note over 32 MiB is reported, not read. The app stops showing notes under `build/`, `dist/` and
   `out/`, a reversal the record states; agents still do not see them. No note is dropped
   silently: when a skipped folder holds notes or a limit cuts the walk, the app and the agent are
   both told, as that record specifies. This spec builds on the rule and does not decide it.
2. **Mapping share** is Rust's: half up, never 100 while any ability is uncovered; 49.5% reads 50%.
3. **The website's maps** rescale on resize.
4. **Korean order** comes from `icu_collator` with `ko` tables; any title pair it orders
   differently from WebKit's `Intl.Collator('ko')` (criterion 6) is listed here by name.

5. **Summary freshness reads the kind and the members from the note on disk.** Whether a note
   is a summary (its kind), whether it holds at least one member and how many it holds are read
   from the file on disk, where TypeScript read all three from its newest commit; the two clocks
   still come from committed history. An uncommitted change of kind, or an uncommitted removal of
   every member, therefore changes the verdict: the note becomes a summary, or stops being one,
   before the change is committed. Any other uncommitted membership edit changes only the member
   count; the verdict and its dates are unchanged.
6. **History dates are author times.** Rust dates a revision by its author time where TypeScript
   used the committer time; the two differ after a rebase.
7. **A map-analysis line dated in a form other than ISO 8601** that `Date.parse` accepted no
   longer counts for the map's analysis chip, as the server already read it.
8. **`unavailable` names an unreadable note.** Summary freshness lists a named note whose file
   cannot be read with the notes whose history Git could not read.
9. **A summary history past a bound is not judged.** A note with a revision listing more than
   10,000 members is listed as `unavailable`, where TypeScript judged it however long that took;
   a revision over 2 MiB was `unavailable` in both. The 30 s budget is checked before each note,
   where TypeScript also checked it before each revision, so a note being read when the budget
   runs out is read to its end.
10. **A vault folder Git cannot name is not checked.** When a folder name on the vault's path
    holds a line break or a carriage return, or is not text, summary freshness answers unchecked
    and shows nothing, where TypeScript asked Git with the folder's literal spelling.
11. **The agent's summary freshness reads as the map's.** `validate_vault` and
    `maintenance_plan` read each past revision with the vault reader, where the server read only
    inline lists: a summary written with a block list or opening with a byte-order mark gets a
    verdict, and a change of line endings alone or of list style alone moves no clock. The same
    bounds apply (10,000 members, 2 MiB, 30 s), and a note not read is counted in the hint as not
    judged.
12. **The index, the badges and the related notes arrive with the folder.** While a folder is read
    for the first time they appear once, when the read ends, where TypeScript grew them note by
    note. After a save the old list stays until the new answer comes, a few milliseconds behind the
    map.
13. **Lists follow the app's language.** Siblings and ties in the index and the documents tree are
    ordered by the collator of the language the app shows, where TypeScript used the computer's;
    equally connected capabilities are ordered by the name shown.
    Domains that a change reaches equally often are ordered the same way.
14. **A change's spread waits for its answer.** Until Rust has answered for the concept in focus,
    the map lights no dependent, the path chip names the pair without an outcome, and full detail
    leaves its part out; the signal then plays once. When Rust fails, the part stays out.
15. **A very tangled folder may count its dependency loops differently** once the 500,000-state
    budget is spent; the count is still marked as partial.
16. **The app counts the problems an agent counts.** Settings and the map show the errors and
    warnings `list_concepts` shows, so a missing definition, boundary or uncertainty and a
    reference to nothing now count, and a node its parent contains no longer lacks a `domain:`.
    `docs/ontology` stays at 0 and 0; a generated folder of 2,000 notes goes from 1,531 errors and
    844 warnings to 1,531 and 4,168. Notes without `kind:` stay uncounted, where the agent's count
    includes their references to nothing.
17. **A document's panel shows every finding the count includes**, one row for each code with how
    many there are. A missing list member is named as it is written, and a `domain:` written as a
    list is not a gap.
18. **The documents page waits for the folder's first lists**; when Rust fails, it shows every
    document.
19. **The map's counts and an opened branch wait for Rust's model.** The line that counts what the
    map shows appears once Rust has answered, where it could first say zero; after a save the last
    counts stay until the next answer. Opening one domain or capability in Flat makes a model of
    that part: the overview stays drawn until it comes, and if Rust gives none the branch opens as
    the tree of columns.
20. **`?synth=N` is the tests' alone.** The address no longer draws a made-up map in the app: the
    faked runtime of the browser specs opens a made folder of that size, so the specs drive the
    same path a real folder takes. The "Performance test" line and its sentence are gone.
21. **The agents' check tells a comment from code as the map did.** `validate_vault` had lost part
    of the written rule (`2026-11-27-evidence-ignores-comment-edits.md`). Removing
    `// @ts-nocheck`, or pointing a Go, Python or Java import at another module, now makes a concept
    stale; an edit to a comment in YAML, CSS, shell or C no longer does.
22. **A Rust file that was only wrapped again is unchanged on the map.** When rustfmt splits one
    call over three lines, the concept that cites the file stays current, where the script's
    line comparison called it stale.
23. **More of what a note cites is found.** A code path written in `elements:`
    (`elements: [src/pay/card.ts]`) counts as cited code, spaces around a `path:` are ignored, and
    an element named by the `slug:` in its note is found.
24. **Git's answers stay until the next one.** After a save the map keeps its stale marks, where
    it went back to reading when the concepts changed. "Days ago", the recent lens, the Library's
    recently changed strip and an open concept's change label count from each answer, where
    TypeScript counted from when the screen opened; the strip appears a few milliseconds after the
    list.
25. **An uncommitted note is known by its whole path.** A change to `other/docs/a.md` no longer
    marks the folder's own `a.md`, which TypeScript matched by the end of the name.
26. **The Changes page shows its groups and summary once Rust has placed the files.** TypeScript
    worked the concepts out in the same frame as the commits.
27. **The Library's rows arrive when the first read ends.** While a folder is read for the first
    time, the wiki column's rows and the Sources table's folders come once, where they filled in
    file by file; the line that counts the pages still moves, and an original not measured yet
    reads as being checked.
28. **The newest page beside a saved answer is never another answer.** Pages under `wiki/answers/`
    are left out, so a replaced version of an answer is no longer named as the newest page.
29. **A problem names the file's own line in a page with Windows line ends**: line 19, for
    example, where it read 16.
30. **An answer the app cannot judge is refused** with `page-not-judged`, where it was filed
    without a check.
31. **Coming back to the Library draws the last answer at once**, and an original whose file did not
    change is not hashed again.
32. **A round checks the pages as the open folder holds them**, kept current by the watcher, where
    it read each page from disk once more. Originals are still hashed afresh.
33. **A surface that is closed asks nothing**, so the first opening of one draws its answer a moment
    later: the agent dock's suggestions, the count of documents that cannot be read in a folded
    INDEX, and a selected concept's recent-change lamp. One opened before shows what it last had
    until the new answer arrives, except the lamp, which is unlit until then.
34. **A folder's picture on the first screen hangs its concepts as the map does.** An element that a
    capability lists is joined to that capability, where the picture joined it to its domain. A
    folder keeps its old picture until it is opened again.
35. **An agent's proposed change is previewed as it will be written.** Lines the change does not
    touch keep the person's own quotes, comments and spacing; the preview used to write every line
    again, so `display_en: "Product Options & SKUs"` could read as a change nobody proposed.
36. **The first screen's example shows a whole unknown.** A sentence that runs onto a second line
    is shown to its end, where it stopped at the end of the first.
37. **A document's short text keeps the line under an empty heading.** A bare `##` hid the line
    after it as well.
38. **An imported block is named by its real heading.** A `# ` line inside a code block is no
    longer taken for the name, and a note with Windows line ends gets its name too.
39. **Neural appears complete.** Its first picture is the finished cloud, where it was a rough one
    that moved into place on screen; until it comes the flat map stays and works. After a change,
    the picture on screen holds still until the new cloud is there, then moves to it.
40. **Neural is not drawn past 2,048 domains**, the limit the Flat map and Hex already have. The
    flat map stays.
41. **A folder whose domains are exactly alike may set them down in another order** in Neural:
    nothing about them decides which stands where.
42. **Opening a branch while Neural is on rests the map 26 px further right**, because the branch
    is placed after its model is known.
43. **On a map without a domain, what a chip opens stands clear of what is shown** and of the rest
    of what it opens. Concepts stand up to 23 px from where they did; where a chip's crowd cannot
    be pushed clear, each concept takes the nearest free spot. Two chips open at once in a very
    large folder may still lie over each other.
44. **A dragged concept moves at most its nearest 512 concepts.** Paths differ by up to 1.8 px from
    the library's in the recorded drags.
45. **A folder with one domain, or with one holding half the cloud or more, gets another Neural
    picture.** Its concepts start spread over the domain's whole ring, where many started on one
    point and were pushed apart one pair at a time. Their spacing stays within about 2 %.
46. **When Rust gives no cloud, the map says the arrangement failed** and offers Arrange again, in
    the words the flat map already uses. Before a first cloud the flat map stays and works; after
    one, the last cloud stays, without the concepts added since.
47. **Opening a concept waits for Rust's answer,** and one that fails is drawn as a tree.
48. **A map without a domain whose arrangement passes 10 s is refused** with the same notice. On a
    first open no map stands behind it. No folder under 20,000 files reached it when measured.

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
   moves only the domains it touched and updates counts and search. When the change arrives while
   the map is being arranged, the running layout finishes and the map is drawn once, on the newest
   revision. When more than 10,000 paths change at once, the lists start again from empty and fill
   as on open.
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
| Stale answer | Out of scope — the website sends no requests | Never shown: a reply older than the revision or request number, or of another open, is dropped |
| Folder streamed again | Out of scope — the website has no watcher | After `reset`, lists fill as on open and the map shows `mapEntry.mapComing` over the last drawing; next: browse as nodes arrive |
| Notes the walk left out | Out of scope — the website walks no folder | The notice record `c523326c` specifies; its key and next step belong to that record, and this spec adds no copy for it |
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
  budgeted; 50,000 is measured and must neither freeze nor crash; past 100,000 files the walk
  stops as today (`src-tauri/src/vault/walk.rs:110-112`) and says so (declared change 1).
- **First run and a cold index.** No stored rows: Rust parses every file; nothing waits on the
  index.
- **Hangul.** Search matches a syllable in progress and initial consonants as today; titles with
  Hangul are measured by the WebView in the app and from the Pretendard faces for the website.
- **A moved, renamed or unreadable folder.** The open folder fails with today's folder errors; a
  root that disappears while open ends the watcher and shows `rootEntry.lostVaultMissing`.
  Opening another folder or closing the window cancels the open at its next file batch.
- **Two edits at once.** One debounced batch is one revision. A search asked before it is answered
  again on the new revision; a running layout is not cancelled by it (The boundary,
  Cancellation). A write every 300 ms still lets the map draw (criterion 8).
- **A path that leaves the folder.** `read_vault_text_file` refuses "../outside.md", `/etc/hosts`
  and a link `notes/x.md -> ../../secret.md` with a code, and reads nothing.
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
whole collections, then classified by rule; lines are file lines, comments included. It did not
scan `scripts/`; the scripts that copy a vault rule are assigned below by hand. The script and
its 154 move and duplicate rows are in this spec's pull request description.

A module moves only if its input carries no screen size, font, `measureText`, attention, pointer,
frame time or copy, and its answer is not due within the frame that asks. A hook whose rule moved is
re-filed `stays` once it holds request state only. By that rule `dial/ledger.ts`, `dial/far-counts.ts`, `dial/placement.ts`,
`model/board/hex-focus-plan.ts` and
`changes/change-baseline-store.ts` stay. The change baseline stays in `localStorage`; Rust
computes the diff against it and stores nothing.

| Slice | Group | Files | Lines | Verdict |
|---|---|---|---|---|
| 0 | Shared boundary: pools, module, request registry, bindings, one snapshot type | — | — | New |
| 1 | Flat layout, its input (dial model, order, links, containment) and the site's map graph | 15 | 3,634 | Move |
| 2 | Name search, Library and source search | 12 | 1,806 | Move |
| 2 | Near-title check | 1 | 91 | Duplicate |
| 3 | Walk, read, parse; tree, census, degrees, metrics | 35 | 4,883 | Move |
| 3 | Frontmatter parser, graph derivation, project derivation | 4 | 1,391 | Duplicate |
| 4 | Diffs, staleness, wiki and source rules, two folder walks | 19 | 3,647 | Move |
| 4 | Validation, health, findings, edits, review digest, wiki checks, receipts, path and impact queries | 36 | 7,747 | Duplicate |
| 5 | Agent loop, provider adapters, citations | 10 | 1,522 | Move |
| 5 | Agent tools (PR #4056 deletes them) | 8 | 2,251 | Duplicate |
| 6 | Hex, tree and 3D layouts; drag relaxation | 14 | 4,661 | Move |
| — | UI state, view math, copy, native bridges | 1,147 | 121,840 | Stays |

Moving: 105 modules, 20,153 lines. Deleted as duplicates: 49 modules, 11,480 lines. Staying:
1,147 modules, 121,840 lines; many hooks among them shrink when their work moves. Slice 0 commits
the 154 paths as `tests/contract/architecture/moved-modules.json`.

Each slice owns disjoint files, deletes its TypeScript copy and its tests in the same change, and
passes `cargo test` on the macOS, Windows and Linux lanes. The order
of what remains is the three rounds of the 2026-12-17 revision.

0. **The shared boundary.** Owns `src-tauri/src/open_vault/pool.rs` (the three pools),
   `open_vault/mod.rs`, the request registry, command registration, every `Cargo.toml` and
   `Cargo.lock` change, `src/shared/lib/open-vault/`, the `ts-rs` binding test and one snapshot
   type: the graph as indexes and kind bytes. Until slice 3 the WebView fills that snapshot with
   one `open_vault_snapshot` bytes message per revision, whole or what changed. Writes the `moved-modules` contract test.
1. **The map settles in Rust.** New `src-tauri/crates/map-layout/` and `open_vault/layout.rs`;
   the world build asks for positions from the snapshot. The site build writes both bundled maps
   with a `site-data` binary beside the crate, run by `pnpm build:site`; `deploy-pages.yml`
   installs the pinned toolchain with `--profile minimal` and caches with
   `Swatinem/rust-cache@c19371144df3bb44fab255c43d04cbc2ab54d1c4` keyed on `src-tauri/Cargo.lock`.
   The slice measures the job's cold and warm times and sets its budget and timeout from the cold
   run within the 1.5× contract (`tests/contract/ci-gates/workflow-budgets.contract.test.ts:7-8`).
   Deletes `flat-graph/{layout,separate,seed,scene}.ts`, the dial and `model/layout/` modules
   listed in the inventory except `force-layout.ts`, `run-steps-sliced.ts` and
   `views/sample-map/lib/`. Criteria 2, 3, 4.
2. **Search answers in Rust.** New `src-tauri/crates/name-match/`, `open_vault/search.rs`; deletes
   the matchers and the near-title twin. Criterion 5.
3. **Rust reads and compiles the folder.** `open_vault/session.rs` and `changes.rs` hold the open
   folder as adapters of `open-folder`; `open_vault_snapshot` is deleted. The derived index keeps
   its document rows only if a reopen measures slower without them; its producer is then the Rust
   parser, named by a hash a `build.rs` takes of the parser crates' sources and their locked
   dependency versions in `Cargo.lock`, as `scripts/lib/row-producer.mjs` does today; no crate
   version names it. Lists arrive in the app's display order (Korean collation, then code units,
   `collated-order.ts:1`) through `icu_collator` (Unicode-3.0) with `ko` tables generated in
   `answer-format` the way its English ones are (`collation_data/README.md`); each surface keeps
   its order. Deletes `local-manifest/`, the parser, the derivations. Criteria 3, 6.
4. **One rule each.** The screens read validation, health, findings, staleness, the walk, the
   mapping share and the wiki checks from the crates; the editor saves through `vault-edit`
   (The boundary, Edits). `site-data` gains `validate` and `findings`: `vault:validate`
   (`scripts/vault/validate-vault.mjs:24`) runs the Rust validator through it, the CI job that
   runs it without an install gains slice 1's toolchain and cache steps, and the site's vault
   generator (`vault-scan.mjs:124-135`) takes findings and excerpts from it and fails when the
   binary is missing instead of warning. Deletes the 36 twins and the excerpt copy in
   `scripts/docs-vault/generator/markdown-fields.mjs:98`. `scripts/lib/parse-frontmatter.mjs`
   stays: the repository's doc, record and migration checks parse their own frontmatter with it
   in plain `node`; its header stops claiming to match the deleted TypeScript parser. Criterion 6.
5. **The agent loop runs beside its log.** New `src-tauri/src/llm/agent_turn/`; deletes
   `agent-loop.ts`, `providers/`, `citation.ts` and `next-step.ts`; the panel renders the events.
   Criterion 7.
6. **Every view and the drag.** Hex and Neural layouts in `map-layout`; the bounded
   drag step replaces `force-layout.ts`; graphology leaves. Updates the docs that still describe
   graphology as current: `docs/features/map/canvas.md:11`,
   `docs/PRODUCT-DESIGN-OPERATING-SYSTEM.md:156`, `docs/design/topology-focus-and-scale.md:117`,
   `:174`, and `docs/engineering/tech-stack.md:45`, `:93`. Criterion 2.

## Acceptance criteria

1. **Baseline first.** Given `main` before slice 0, `perf:app-open` first gains `layoutRequested`
   and `layoutDrawn` marks for both the TypeScript and the Rust layout, CPU time per process (main
   and WebContent), a 60 s idle window (today `settled` is a fixed wait,
   `scripts/perf/lib/page-probe.js:414-415`) and a `search` walk, which does not exist today: a
   keystroke script of Latin, Hangul syllable by syllable and initial consonants. When
   `pnpm perf:app-open -- --files=2000 --files=20000 --shape=key --walk=map --walk=search` and
   `pnpm perf:mcp:scale -- --files=20000` run, then the pull request carries layout time and CPU,
   search p95 and max, WebView and main memory, idle CPU per process and the MCP figures for both
   sizes. Fails if any figure is missing.
2. **Layout, then every view.** Given the same run after slice 1 on an M-series Mac, then at
   20,000 the map is drawn within 1.0 s of `layoutRequested` (of `ready` from slice 3 on) using at
   most 1,500 ms of CPU, no frame gap exceeds 50 ms, and each process averages at most 0.5% CPU
   over the idle window; at 2,000 it is drawn within 100 ms. New rows `flat-layout-settled`,
   `flat-layout-cpu` and `idle-cpu` in `scripts/perf/budgets.json`. After slice 6, each view's
   first frame at 20,000 arrives within 300 ms of its request (`perf:app-open` mark
   `viewFirstFrame`), no drag frame takes over 4 ms of main-thread work
   (`scripts/perf/perf-node-drag.mjs`), and `package.json` names no graphology.
3. **Same look.** Given goldens written by the TypeScript layout on synth 2,000, synth 20,000 and
   this repository's vault before its deletion, each storing its full input (graph, area, title
   blocks, pins), and a noise floor from the TypeScript layout run against itself with every seed
   moved by 1/1024, when `cargo test -p map-layout` runs on the three lanes, then node
   displacement, in median nearest-neighbour distances, is at most 0.5 at p95 and 3 at the
   largest and at most twice the floor; no two discs overlap; no member lies inside a title or hub
   block (`flat-graph/flat-graph-shapes.ts:180-186`); every domain keeps its angular order around
   the hub; and the output is byte-identical on all three lanes and with pools of 1 and 16 threads.
   It runs again after slice 3, on Rust's graph. Dark-mode stills of this repository's vault at
   1512, before and after, are attached to the pull request.
4. **Site maps.** Given `pnpm build:site` after slice 1, when `/sample` and `/download` load, then
   they draw from committed JSON that `site-data` wrote (125 concepts on `/sample`), the site bundle holds no
   `flat-graph` layout module, and a build whose sample holds no concept fails (new
   `tests/e2e/gateway/sample-map-from-build.spec.ts`).
5. **Search.** Given 20,000 nodes and the keystroke script, then from keystroke to rows in the
   WebView p95 is at most 5 ms and the maximum at most 16 ms (`name-search-p95`); on a corpus of
   2,000 queries captured from the TypeScript matcher, order, score and matched field are equal
   (`src-tauri/crates/name-match/tests/parity.rs`); body search returns at most 200 snippets from
   `search.sqlite` (`open_vault/search.rs` tests).
6. **One graph, one rule.** Given this repository's vault and synth 20,000, after 50 watcher
   batches applied incrementally, the app's graph hash, findings, health and mapping share equal a
   cold MCP read, and its set of notes equals the server's; a set, because the app sorts in Korean
   collation (`src-tauri/crates/open-folder/tests/app_agent_agree.rs`). `icu_collator`'s `ko` order equals WebKit's
   `Intl.Collator('ko')`, captured in the app's WebView, over 10,000 titles drawn from this vault,
   `templates/starter-vault/ko` and synth 20,000, except the pairs listed as declared change 4
   (`answer-format/tests/ko_collation_parity.rs`). Changing one byte of a `vault-document` source
   gives a new row producer name (`src-tauri/build.rs` test). `vault:validate` and the site's
   generator report the Rust validator's findings on this vault. No module under `src/` imports a
   frontmatter parser (`tests/contract/architecture/no-vault-parsing.contract.test.ts`), and
   `tests/contract/architecture/moved-modules.contract.test.ts` fails while any path in
   `moved-modules.json` exists. In `scripts/perf/budgets.json` at 20,000: `loaded-first-open` from
   6 to 3 s, `app-webview-steady` from 520 to 380 MB, `app-main-steady` from 150 to 250 MB
   (the documents, graph and name index now live in the main process), and a new
   `app-steady-sum` row set below criterion 1's measured sum; all four hold.
   `perf:mcp:scale -- --files=20000` stays within its budget after slices 3 and 4.
7. **Agent loop.** Given a recorded turn against a fixture provider, a fixture WebView that
   declares zero vault characters changes no audit line; each line's `scope.vault_chars` and
   `tools` equal a recount of the body sent; an audit file that cannot be written sends nothing;
   Stop during a send leaves the reserved line, finalized, within 200 ms; the caps of 6 rounds,
   6,000 and 40,000 characters hold; the panel shows the recorded rows; and no tool reply text
   reaches the WebView (`src-tauri/src/llm/agent_turn/tests.rs`, new
   `tests/e2e/agents/vault-agent-turn-in-rust.spec.ts`).
8. **Recovery and refusal.** Given a debug build told to fail one layout, a debug build that
   panics inside one layout job, and a note changed while a layout runs, then the app keeps
   running, the map keeps its last drawing, shows `mapEntry.arrangeFailed` with the code,
   "Arrange again" succeeds, and no layout of an older revision or another open is ever drawn;
   with a write every 300 ms, the 20,000-note map is drawn within 2 s of `ready`; a watcher batch
   past 10,000 paths arrives as `reset` and a new revision (new
   `tests/e2e/map/map-arrange-recovery.spec.ts`, `open_vault` cancellation tests).
   `read_vault_text_file` refuses planted "../outside.md", `/etc/hosts` and a link
   `notes/x.md -> ../../secret.md`, and a note over 32 MiB (`vault::read` tests); a
   `human_decides` note saves from the editor (`vault-edit` editor test). On the Windows beta, by
   hand: synth 2,000 opens, the map settles, a Hangul search answers.

## Risks

1. **The map looks different and the owner rejects it.** Barnes-Hut trees and float order differ
   from graphology's. Answered by goldens and tolerances before any deletion (criterion 3), stills
   for the owner's eye, and the same budgets; a better layout is a later, declared change.
2. **The boundary eats the gain.** A large JSON message or a slow invoke in WKWebView makes a long
   task. Probe in slice 0's first day: time an invoke round trip and a 2,000-node message on the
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

None. The walk rule (declared change 1) is record `c523326c`'s decision, not this spec's. The
agent loop moves because the audit line's scope should be counted by Rust from the body it
composed, not declared by the WebView; reverse by keeping slice 5 out of the merge.

## Revisions

- 2026-11-29: first draft.
- 2026-11-29: declared change 1 now points at the lead's walk rule (the union of both skip lists,
  in `confined-files`, decided in the walk-rules slice) instead of deciding the app's rule here;
  the app stops showing notes under `build/`, `dist/` and `out/`.
- 2026-11-29: applied the independent review's 22 findings at `e082814cf1`: the walk rule cites
  record `c523326c` and this spec merges after it; a shared slice 0; `(open_id, revision)` on
  every message, three pools, message caps, `reset`, and layouts a write never cancels; the move
  rule and six modules re-filed as Stays (105 moving, 20,153 lines); a hashed row producer name;
  the `scripts/` copies assigned; the agent loop's reason restated as Rust counting the scope;
  path confinement, `catch_unwind`, the editor's write calls and the reservation; Korean
  collation tables and parity; layout tolerances in nearest-neighbour distances with a noise
  floor; the harness marks, named budget rows and site-build cache; slice 6's criteria and doc
  updates; the dated memory figure. `AGENTS.md` and `docs/ARCHITECTURE.md` state the rule for new
  work.
- 2026-12-01: slices 1 and 2 shipped their pure parts. Search runs in the `name-match` crate
  behind `open_vault_search`; the TypeScript matchers stay as the palette's fallback until the
  browser harness stubs that command. The flat layout runs in `map-layout`: 20,000 concepts lay
  out in 430–480 ms of wall time and 2,000 in 17–27 ms, both inside their targets, but CPU time is
  2.2 s against the 1.5 s target, because 99.4% of separation calls end at their round limit.
  The target is missed and kept; the next layout slice cuts the rounds. `serde_json`'s
  `float_roundtrip`, which `map-layout`'s dev-dependency turns on across the workspace, made a
  number past `f32` a parse error, so the embedding reader now reads `f64` and narrows.
- 2026-12-10: the owner chose to finish the layout move in Rust. This round's plan departs from
  slice 1's deletion list: (1) a layout request carries its own input, the model the WebView is
  about to draw with its domain order, area, measured title blocks and pins, so the dial model,
  order, links, containment tree, placement and title modules stay in TypeScript until slice 3
  makes Rust's graph the input; (2) requests are numbered per window, a newer one cancelling the
  older, with no open id or revision until slice 3; (3) `/download` runs no Flat layout and needs
  no layout file, only `/sample` does; (4) the drag keeps a small relaxation of Atlas's own in
  TypeScript, capped in bodies and iterations, because an invoke resolves after the frame and
  `/sample` drags on the website, so graphology still leaves; (5) one layout program
  (`site-data`) answers the site build, the faked app runtime and unit tests; (6) goldens hold
  p95 at most 0.001 and largest at most 0.01 nearest-neighbour distances under the spec's outer
  bound, each with a digest of the positions' bits asserted on every lane; (7) gap G1, CPU time
  at 20,000 concepts over 1.5 s, stays open: cutting the separation rounds moves positions by
  design, so it is its own later slice judged at the outer bound with stills.
- 2026-12-14: the owner asked for every listed module still in TypeScript to go. 146 of 154 remained
  (1,120 KB). What the code shows today, against the plan above: the Flat map still lays out in
  TypeScript, since only tests call `open_vault_layout`; slice 4 need not wait for slice 3 as a
  whole, because the source-text readers need no graph, while `meaning-findings`, `not-mapped-areas`
  and `line-cite` run inside slice 3's reader and leave with it; the name matchers also serve the tree
  filters, project ranking and settings search, so deleting the search fallback alone removes little.
  The work therefore lands as rounds, each one integration branch:
  (1) source text read by Rust commands, and modules nothing imports; (2) the Flat layout, with
  `/sample`'s positions written at build time, so graphology leaves; (3) Rust holds the open folder:
  walk, read, parse, graph, tree, census and projects, replying first in today's shapes; (4) one rule
  each for validation, health, freshness, review, wiki checks, receipts and the editors, after a byte
  comparison of `vault-edit` with today's saves; (5) search and the Library lists; (6) the agent loop,
  which waits for nothing but changes what the audit log counts and so takes the one-way-change
  review; (7) the other layouts. The list is done when every row is deleted or re-filed as `stays`
  with its reason. Seven modules are re-filed now: per-frame motion (`relayout-home`, `separation`),
  view folding and ordering (`density-gate`, `tree-order`), the synthetic graph behind `?synth=`,
  one percentage's words (`share`) and the baseline's storage format (`change-baseline-persist`).
  None is a rule an agent shares, so record 70acd733 stands. Removed now: `map-reach`, whose screen was
  never built, and the V1 meaning transition, which only its own test imported.
- 2026-12-14: round 1's screens read source text from Rust. The citation pane and popover, the
  outline, the list search, the question desk, its Jev check, report filing and the organization
  quote dialog ask `read_source_units`, `read_source_passage` or `read_source_outline`. The six
  TypeScript readers (43 KB, `source-units.ts` above among them), the parity contract and its
  fixture script are gone; the recorded answers stay as the crate's own test.
- 2026-12-15: round 6, part A: the API-key agent panel's turn runs in Rust. The runner
  (`src-tauri/src/llm/agent_turn/`) composes each provider body, sends it after its audit line,
  runs the bundled MCP server's tools and judges citations; the panel sends the question, answers
  the gate before each tool call by the ACP chat's write rule, and draws the runner's events
  (`tauri-agent-turn.ts`, `src/widgets/vault-agent-panel/model/turn-events.ts`). A held write
  stays in the app and Apply names it. The Anthropic, Gemini and local adapters, the adapter
  index and the panel's tool executor are deleted; their recorded turns stay as the runner's
  goldens. The loop has a second caller this spec never named: the Library's local-model Compile
  (`compile/use-local-compile.ts`), whose own three tools are not MCP tools. So `agent-loop.ts`,
  `providers/openai.ts`, `provider-adapter.ts`, `provider-response.ts`, `citation.ts` and
  `next-step.ts` stay, with the four Compile modules, until part B moves Compile's turn; until
  then criterion 7's first two clauses hold for the panel only. Criterion 7's last clause is
  narrowed: two texts from tool replies still reach the WebView because the person reads them to
  decide, the server's `confirm: false` preview on a held write and the error text of a failed
  Apply. The `chat.rs` lines cited under Today are stale; the facts now sit at `chat.rs:52-63`,
  `:207-215` (the declared scope) and `:221-226` (reserve, then send).
- 2026-12-15: round 2 lands. The Flat map lays out in Rust: the world build makes the model, its
  measured title blocks and its pins in TypeScript, then awaits `open_vault_layout` through one
  client per window (`flat-layout-client.ts`), and the previous map stays drawn until a fully
  placed picture replaces it. A failed or timed-out arrangement keeps the last map and offers
  Arrange again (`mapEntry.arrangeFailed`, `mapEntry.arrangeAgain`); the route error boundary no
  longer receives layout failures. The TypeScript layout (`layout.ts`, `separate.ts`, `seed.ts`:
  959 lines) is deleted with its tests; before it went, a parity test and a sweep of map areas
  and locales held Rust to it at the goldens' tight bound on today's inputs (this repository's
  vault, the storefront sample in four locales, 2,000 generated files, a pinned rebuild), and the
  four `/sample` frames it wrote stay as Rust goldens. Departures from the plan above:
  (1) cancellation stays per window: a newer build (new graph, area, labels or pins) cancels the
  older, as before; "a changed batch never cancels a running layout" waited for slice 3 (closed
  2026-12-18, below); (2) `/sample`'s positions are not computed by `pnpm build:site` but written ahead of
  time by `pnpm sample:layout` (the `site-data` program, Pretendard widths) into one committed
  file per locale for a fixed list of window frames; a digest of their inputs fails a contract
  test when stale, and Rust's output is byte-identical on every system, so a committed answer
  equals a build-time one while the Pages deploy, the e2e build and `pnpm dev` need no Rust
  toolchain; reverse by running the same script from `build:site`; (3) unit tests, the faked app
  runtime and `pnpm ui:look` lay out through one helper
  (`scripts/design/look/layout-program.mjs`) that refuses a missing or stale program and names its
  build command; CI's unit lane takes a Linux `site-data` artifact as it takes the MCP program,
  and the e2e `surfaces` job needs it; committed recorded replies were rejected, since a request
  at synthetic scale is 0.4 MB and every test edit would need a rerun; (4) `moved-modules.json`:
  the three layout modules are marked deleted, `flat-graph/scene.ts` is re-filed `stays` (it holds
  the session's drawn positions as pins and turns the reply into the painted scene; no rule an
  agent shares), the layout's input modules (`dial-model`, `order`, `links`, `containment-tree`,
  `sample-map-graph`, `read-sample-census`) move to slice 3 because they stay until Rust's graph
  is the input, and the realm and concentric layouts (`dial/layout.ts`, `model/layout/layout.ts`)
  move to slice 6 with the other layouts, so slice 1 has no live `move` row; (5) the drag is kept
  for the later round: graphology's ForceAtlas2 still moves the dragged concept
  (`model/layout/force-layout.ts`), since the relaxation this spec's 2026-12-10 revision expected
  was removed unwired and a drag change needs its own motion proof; graphology therefore stays in
  `package.json` until slice 6, and item (4) of the 2026-12-10 revision is superseded. Gap G1
  (CPU at 20,000 over 1.5 s) stays open.
- 2026-12-15: name search moves to Rust ahead of round 5, split in two. Round 1 (this one) is every
  name search over the open folder; round 2 is the documents palette's ranker, the Library source
  search and the question desk, which have no Rust code yet, and takes criterion 5's body-search
  clause. Four commands answer round 1, all called from `tauri-open-vault.ts`:
  `open_vault_search` (unchanged), `open_vault_rank_projects`, `open_vault_name_filter` (a bit per
  concept or document) and `open_vault_similar_title`. Snapshot format 2 adds kind `unknown` and a
  documents table (slug, path, names), so the palette's "unknown" chip answers. The TypeScript
  matchers and their fallback are deleted (`match.ts`, `match-projects.ts`, `node-name-match.ts`,
  `similar-node-title.ts`, `tree-query.ts`); three rows are re-filed `stays`: `hangul-match`
  (the mark inside a listed row and the settings list), `match-reason` (row copy) and `filter-tree`
  (folds the drawn tree to Rust's matches). `use-source-search` is re-filed with round 2. Every
  search surface follows one state table: hold the last answer's rows until the typed input is
  answered (`aria-busy`, `data-answered-query`); after 400 ms behind, say "Searching…" in the
  count's place; a remembered Enter opens the answer's first row; a failure, or no reply in 10 s
  (`no-answer`), is held until the next answer with "Search again"; a folder change drops the rows.
  This adds strings beyond the two above, in all four locales: `searchWidgets.globalSearch` and
  `searchWidgets.projectSearch` `searching`, `searchFailed`, `searchAgain` ("Search could not run
  ({code}). Your files are unchanged."); `topology.index` the same three; and
  `vaultWidgets.parts.sidebar` `treeSearching`, `treeSearchFailed` ("Search could not run ({code}).
  The list is shown without it."), `treeSearchAgain`.
- 2026-12-16: round 4, Tier B: three modules moved to Rust. The Git panel's predicted subject and
  counts come in `git_diff`'s own reply (`atlas-git-changes.ts` deleted); summary freshness is one
  `summary_freshness` command judged by `vault_validation`'s rule (`summary-freshness.ts`, and the
  per-revision commands `vault_node_revisions` and `vault_node_revision_content`, deleted); the map
  analysis record is read by the `map-analysis-record` crate the server writes it with, through
  `read_map_analysis_record` (`map-analysis-record.ts` deleted). Their tables are JSON that Rust
  tests read. Declared changes 5 to 8 come from this round, and 9 to 11 from its review, which
  bounded the history read by members, bytes, time and a newer request and read each past
  revision with the vault reader. Measured: invokes per folder open for summary freshness 49 to 1
  on this repository's vault; the app binary grew by 380,256 bytes (1.36%) for linking
  `vault-validation` and what it pulls; one read of a 1 MiB map-analysis record crosses the
  boundary in 931,408 bytes at worst, where its text took 1,182,780, and in 444 bytes at best.
  What the round's plan found first: (1) the editors' saved bytes and
  `vault-edit`'s differ on their face (trimmed body and final newline, no frontmatter block, folded
  multi-line values), so each difference is a decision on which writer wins before Tier C's
  editors move; (2) `slugify.ts` has no Rust twin: it keeps every Unicode letter and digit, while
  both Rust slug rules keep only `a-z`, `0-9` and Hangul syllables, so its ledger row is not a
  duplicate; (3) shared tables were run by TypeScript alone: the validator table now also asks
  the MCP server, and the map-analysis line table is read by a Rust test, but most remaining
  modules are still compared with recorded answers; (4) `validateVaultDocument`, the raw-text
  validator, has no production caller and is kept as the public spec's reference; (5) seven slice
  4 modules import slice 3's `parse-frontmatter.ts` and three run inside its reader `md-entry.ts`,
  so the frontmatter parser's deletion is the last step of slice 4, not of slice 3.
- 2026-12-16: slice 2's Library source search moved to Rust. `search_source_units` reads, folds and
  matches the sources and answers each file's first passage and its count; `use-source-search.ts`
  keeps the plan, phases and progress and is re-filed `stays`. Over 200 generated files of 20 MiB the
  first keystroke sent the WebView 38,265,865 bytes of text and now sends 16,194, and no later
  keystroke matches on the WebView's thread. Held to 44 queries recorded from the hook before it
  changed (`tests/fixtures/source-search-golden.json`). Rust and V8 lower-case all 1,112,064 Unicode
  scalar values alike, alone and beside a Greek sigma. WebKit on macOS 26.6 writes a sigma
  differently only beside 40 private-use characters Apple reserves (U+F870 to U+F8B8), so a search
  for such a word can now differ there.
- 2026-12-16: snapshot format 3 adds each document's kind byte and a projects table (names,
  description, category, tags, stack, date, hub), so `open_vault_rank_projects` takes the typed text,
  an optional hub filter and a row limit and ranks what Rust already holds; the cards a request
  carried, and their limits of 2,000 and 1 MiB, are gone. Sending the cards in parts was rejected: a
  newer number cancels an older one of its kind, so the parts would wait on each other, and a
  20,000-project folder would send about 18 MB per key. `open_vault_similar_title` names the list it
  looks in (`concepts` or `documents`) and replies with a `position` in it. A snapshot is reused only
  while it is the window's newest; a request refused `stale-revision` for a snapshot the page still
  holds sends it once more and is repeated once (`ask-on-snapshot.ts`). Preparing a snapshot takes a
  bounded multiple of its size (`name-match/tests/prepared_memory.rs`).
- 2026-12-16: a save sends `open_vault_snapshot` what it changed, not the folder. The body has two
  forms, told apart by its first byte: 3 is a whole snapshot, as before, and 131 (3 with the top bit
  set) a change of the revision it names. After that byte a change carries the open id, the revision
  it changes and how many project ids it adds; then, for the concepts, the documents and the
  projects, the runs that give way (position, rows removed, rows added); then the added project ids
  and the arriving rows. Only arriving rows are prepared; the new revision shares every other row
  with the old one, which running requests keep reading. A change of another open is refused as
  `stale-open`, of another revision as `stale-revision`, and one that is cut short, overlong or out
  of order as `snapshot-malformed`, each before memory is taken for what it only claims to hold. The
  caps on bytes, rows and strings hold for the revision a change makes, so many small changes end
  where one snapshot would. After any refusal the old revision still answers, and the page sends the
  folder whole, once. It also sends it whole when more than one eighth of the rows changed, and once
  the changes since the last whole snapshot cost more bytes than that snapshot did; equal content
  sends nothing. Two hundred random saves answer as a whole snapshot of each would, in Rust
  (`name-match/src/wire/change/tests.rs`) and from the page's own bytes
  (`open-vault-revision.test.ts`). `cargo run --release -p name-match --example change_timing` times
  both forms.
- 2026-12-17: the owner asked for the 124 modules left to be finished now. Two go at once because
  nothing imports their code (`kind-stats.ts`, `recent-changes.ts`). Two that were re-filed `stays`
  on 2026-12-14 named no input of the move rule and are open again: `tree-order.ts` moves, because a
  second collator orders the same titles differently on two surfaces, and `synth-vault.ts` leaves the
  product for the faked runtime. `force-layout.ts` stays once it is a bounded relaxation without
  graphology, because a drag is answered within its frame. `frontmatter-codec.mjs` is a second
  parser inside `src/` the inventory missed; it moves to `scripts/lib/`.
  The rest lands as three rounds, each one integration branch. (1) What needs no held folder: the
  `open-folder` crate beside the running path, the remaining layouts and the drag, Compile's turn,
  the documents palette and the question desk, the map's input and the `/sample` graph, the lists a
  folder is read as, and the switches whose Rust half exists. (2) Rust's folder becomes the source:
  the watcher hands its batch to `open-folder` in the app process, a save sends nothing from the
  WebView and one message of changed rows to it, only Rust numbers revisions, and
  `open_vault_snapshot` goes in the same change; then each rule's TypeScript copy. (3) The last
  importers of the parser, and the ledger test that fails while a row is neither deleted nor
  `stays`. Screens keep today's row shapes as a mirror they never parse, derive or sort. No slice
  may slow a save (`pnpm perf:edit` against v2.16.0), a first open or a reopen.
  The editor's slug rule is ported beside the MCP server's, which is a public contract and does
  not change here.
- 2026-12-17: round 6, part B: the Library's local-model Compile turn runs in Rust
  (`src-tauri/src/llm/agent_turn/compile/`, command `compile_turn`). The Library names the folder,
  its sources and its pages and receives progress and proposals; the app composes each body,
  counts its scope from that body and sends it through the same logged send as the panel's turn.
  Writing still waits for Allow. The 11 files part A kept for Compile (`agent-loop.ts`,
  `agent-turn.ts`, `citation.ts`, `next-step.ts`, `providers/openai.ts`, `provider-adapter.ts`,
  `provider-response.ts` and the four Compile modules) are deleted; their recorded turns, endings
  and texts stay as the runner's goldens. `llm_chat`, whose page supplied both the body and the
  scope its own audit line recorded, is retired; it had no other caller. So part A's "until part
  B" ends here: criterion 7's first two clauses now hold for both callers. Compile's reads are
  stricter than the page's were: a source is read once, through the raw-source reader, so the
  bytes checked for size and hashed are the bytes sent; a link anywhere on a source's or a page's
  path is refused, where the old file list skipped links and the first Rust reader followed one
  that stayed inside the folder; a hidden or credential name is refused by the reader itself,
  whatever the page listed. An audit line keeps at most 1 KiB of each tool call's target, for the
  panel's turn as well, since every later line of a turn copies all of them.
- 2026-12-17: the 3D tree and Neural's earlier Cone and Strata arrangements are retired (the
  owner, 2026-12-17), so slice 6 moves only the Hex and Neural layouts; the inventory table keeps
  its 2026-11-29 counts.
- 2026-12-18: round 2a (slice 4's rules that the app and agents share) moved the editor's saves,
  the wiki-page write check, the meaning-transition record and the agent turn's baseline to Rust,
  shipped as v2.17.1. Declared differences, each on purpose: a hand save writes relations in the
  agents' fixed order and title heading form, so a first save may reorder a note once (N1, 12 to
  20 byte-level cases); the wiki check and the record each answer two or four edge cases as the
  agents' code does (N2, N3); the baseline hashes skipped dotfiles as the agents' undo does (N4).
  `vault:validate` runs the Rust validator through `site-data validate` (N5); the site generator
  keeps its TypeScript import until the last slice.
- 2026-12-18: the website's `/sample` page is removed, so its map, its graph build
  (`site-data graph`) and its title measuring (`site-data measure`) leave this plan; the
  `/download` stage is the website's one map. The sections that still name `/sample` describe it
  as it stood.
- 2026-12-18: there is no `open_vault_document`. `read_vault_text_file`, which the page already
  reads every note with, is confined to the granted folder in the same way; it now also refuses a
  note over 32 MiB, and criterion 8's planted paths are its tests. A second command would have read
  the same file behind the queue of saves.
- 2026-12-18: a screen's question reads the graph the page draws (`OpenFolder::concepts` and
  `relations`), not `agent_graph()`. The agents' graph refuses a folder whose notes have no `uid`,
  draws `domain:` the other way round and looks at every file again (about 240 ms at 20,000 notes).
- 2026-12-18: the tree, the censuses, the related notes and the realm ledger come from
  `open_vault_tree_facts` (declared changes 12 and 13). `vault-shape.ts` did not move with them:
  some fifteen places read the shape at once, among them the rail and the not-found page, and an
  answer on its way would show the wrong one. Rust will send the shape with the folder's counts
  in round 3.
- 2026-12-18: reach, the path lens, health and the changes since the baseline come from
  `open_vault_reach`, `open_vault_health` and `open_vault_changes` (declared changes 13 to 15).
  Health has one implementation, in `ontology-graph`, but the app and the server still ask it
  differently: the server resolves longer name endings and NFC, skips elements a project already
  contains, warns of loops past eight, and counts malformed lines in every document.
- 2026-12-18: validation, the review lists, the line check and the concept gaps come from
  `open_vault_validation` and `open_vault_line_cite` (declared changes 16 to 18). `site-data
  findings`, which slice 4 planned, is gone: the generated manifest no longer records findings,
  because nothing read them.
- 2026-12-18: the map's model and both views' layouts are made from the folder Rust holds
  (declared changes 19 and 20). `open_vault_layout` takes the open folder's number and revision
  instead of the graph; while the folder is still being read it takes the rows streamed so far, and
  one function (`map-model`) makes the model of either, so nothing changes on screen when the last
  file is read.
  `containment-tree.ts`, `order.ts`, `synth-vault.ts` and the model half of `dial-model.ts` are
  deleted; `dial-model.ts` and `links.ts` stay for drawing only. The gap round 2 left is closed on
  the page's side: a save never cancels a layout already asked; the saved graph's build waits for
  its answer, whose positions pin every domain the save did not touch, and the map is drawn once
  (`flat-graph/running-layout.ts`). A resize, a view change or Arrange again still outdates it. A
  request whose revision the folder has passed is refused as `stale-revision` and asked again once
  the page draws the same concepts at the newer one. A layout is kept by what its model says, not
  by its revision, so a save that changes no relation and no title block asks for no layout. One
  save reaches the map as several lists (the concept, then the changed marks and the counts Rust
  answers); the build the first one started goes on and its world takes the newest marks as it
  lands, so one revision costs one build.
- 2026-12-18: evidence states, note dates, the recent lens and the capabilities a changed file
  belongs to come from `open_vault_evidence_states` and `open_vault_doc_dates` (declared changes 21
  to 26). Screens and windows share one read of Git per revision, made after the folder is let go,
  so a save never waits for it. The three commands that dated paths for the page are gone.
- 2026-12-18: the Library's sources, pages, progress, wiki column, Sources table and round check
  come from `open_vault_library` (declared changes 27 to 32), as the rows that changed since the
  answer the page holds. Four modules the ledger listed as moving stay, holding words and drawing
  only: `wiki-page-schema.ts`, `wiki-page-facts.ts`, `wiki-index.ts` and `table-rows.ts`. The
  recorder of the TypeScript lists is retired with the last of them; its recorded files still hold
  `folder-views`.
- 2026-12-18: a question takes only pointers in the folder's turn and is answered on its pool:
  comparing the lists, reach and the tree facts did their work in the turn, where the layout of a
  saved concept waited up to 19 ms for them at 20,000 notes. Screens that want one answer share one
  question per revision, and a closed surface asks none (declared change 33). `site-data serve`
  answers on the same pools, so `perf:edit` measures what the app does.
- 2026-12-18: the page reads no note (declared changes 34 to 38). `parse-frontmatter.ts`,
  `derive-ontology-from-vault.ts`, the project derivation, `vault-shape.ts` and the framed text
  reader are deleted. The folder's shape travels with its counts (`RowsPart.contents`), so no
  screen draws a shape that an answer would correct; a listed folder that is not open is read by
  `read_listed_folder`, and a text in no file by `read_note_texts`. The containment lists and the
  map's kinds are tables Rust generates, because a form needs them within a key press.
  The old readers and Rust were compared on `docs/`, both storefront samples, `templates/` and a
  generated folder of 3,000 notes, and on 1,705 altered copies of their notes.
  `frontmatter-codec.mjs` is in `scripts/lib/`: the site generator runs on install, before any Rust
  is built, so it keeps that reader instead of asking `site-data` (N5 is closed this way). Slice
  6's eleven modules are the only open rows, and the ledger's contract names them.
- 2026-12-19: a fourth pool, `open-vault-folder`, opens a folder, applies its saves and prepares the
  Organization screen's writes; the read pool works out questions only, so however many of them a
  screen asks, none of that waits for one. An approval and a table of contents still ask the search
  pool for what they write first. A question that names notes names at most 64
  (`NOTES_PER_QUESTION_MAX`) and a hash call at most 256 files (`FILES_PER_HASH_CALL_MAX`), each
  refused past that; the page asks a longer list in parts. A round no longer reads the pages it
  watches: what it made of them was shown nowhere. The review list still reads every approved note
  at each revision, on the search pool.
- 2026-12-19: slice 6 is done and no module waits: 133 of the 154 are deleted and 21 stay, each
  with its reason in `moved-modules.json` (declared changes 39 to 44). Neural's cloud and the
  branches and rings of an opened concept come from `map-layout` through `open_vault_layout`; the
  drag's relaxation is the map's own module over typed arrays, and graphology has left
  `package.json`. Measured on an M-series Mac: at 20,000 files with all 11,081 concepts shown,
  Neural's finished cloud took 54 to 56 s and takes 288 and 332 ms, so one run of two misses
  criterion 2's 300 ms; at 1,109 concepts it took 1.2 to 1.4 s and takes about 0.1 s. A map of
  20,000 files without a domain took 0.5 to 1.1 s at each save and takes about 80 to 125 ms. The slowest
  step of a drag went from 11.8 to 1.9 ms, but whole frames still reach 12 to 15 ms at 20,000
  files, so criterion 2's 4 ms a drag frame is missed and stays open.
- 2026-12-19: an independent review found two layouts whose memory grew with the square of a part
  of the folder; both now grow with the concepts (declared changes 45 to 48). The Neural times
  above are for a folder spread over several domains. One domain of 20,000 concepts took 4.4 s
  and takes 0.31 to 0.38 s. Three shapes stay slow and can pass the 10 s deadline: 20,000
  capabilities in one chain (7.4 to 8.1 s in Neural), and, with nothing folded, a ring of 20,000
  children (34 s) and a map of 20,000 (6.8 to 8.7 s, from 60 to 68 s before).
- 2026-12-23: `read_source_outline` is gone with the structure list it filled; a source is drawn from `read_source_units`.
- 2027-01-01: a layout of a whole folder takes up to 16 threads, from 6; one of a folder still being read stays at 6.
