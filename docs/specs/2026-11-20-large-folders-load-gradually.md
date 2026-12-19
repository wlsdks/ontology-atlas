---
title: Large folders load gradually and nothing waits for everything
doc_type: spec
status: superseded
superseded_by: [docs/specs/2026-11-29-app-logic-in-rust.md]
date: 2026-11-20
decisions: []
area: architecture
---

# Large folders load gradually and nothing waits for everything

The planner wrote this on 2026-11-20 against main `737ea7e84`, after #3710 and #3720 merged. It continues `docs/specs/2026-11-20-performance-strategy.md` (called "the strategy" below): the strategy sets the 50 ms rule, the data tiers and the budget table, and this spec plans the next phase. That phase finds every place that still reads, computes, holds or draws a whole folder at once, and replaces it with work that arrives in parts, each part final when it shows. Nothing here was run on the owner's Mac for this spec: the figures are the ones measured on 2026-11-20 and cited with their source, and slice L0 measures the rest before anything else is built.

## The ask

The owner said on 2026-11-20, translated: "Go slowly, not in a hurry. Think carefully: when there is a lot of data, trying to load and render everything at once is very dangerous. It will be extremely slow. The person should just use it smoothly. Load gradually by itself so they never feel it is slow."

The standing rules of the strategy still bind: the installed app (macOS, WKWebView) is the product and Windows must work; folders hold thousands to tens of thousands of documents; no main-thread task over 50 ms after first paint; every performance change reports steady memory, peak memory and what the memory is made of; free CI only; no server; the derived index is rebuildable and never canonical.

## Words used in this spec

- **Map concept**: a project, domain, capability or element. Only these reach the map (`isMapConcept`, `src/entities/knowledge-graph/lib/ontology-tree/canonical-census.ts:16`). The generated `all` shape at 50,000 files has 27,701 of them (1 project, 200 domains, 12,500 capabilities, 15,000 elements) beside 22,299 `kind: document` pages; `key` at 50,000 has about 3,000 among 47,000 plain pages (`scripts/perf/gen-scale-vault.mjs:68-72`).
- **Final**: a mark is final when it is drawn at the place the finished layout gives it and no later step of the same open moves it.
- **First picture**: the first frame that draws a concept of the opened folder.
- **First useful map**: the first frame in which every domain disc and title is drawn and final.
- **Half final** and **fully final**: the first frame in which half, or all, of the map concepts are drawn and final.
- **Reserved disc**: the circle a domain's cluster is promised before its members are placed. A cluster never draws outside it.
- **Per-frame movement**: the largest distance, in screen pixels, any drawn mark moves between two consecutive frames while the person gives no input.

## What happens today when a 50,000-document folder opens

Numbers are from #3720's pull request (`all` and `key` at 50,000, web), the strategy's table, and the lead's brief of 2026-11-20.

1. **Reading.** Files are read in tiers: project, `domains/`, `capabilities/`, `elements/`, then the rest (`build-local-manifest.ts:582`, `:639-645`; decision `docs/records/decisions/2026-10-02-map-draws-while-folder-reads-67579868-8117-4844-b784-e31580012acd.md`). Each file is parsed on the main thread (`buildMdEntry`, `build-local-manifest.ts:372-440`), including a `structuredClone` per document (`:429`).
2. **Partial publishes.** At most once a second, every entry read so far is aggregated again from nothing (`build-local-manifest.ts:715`, `:937`): sorted (`:503`), tree built (`:506-509`), backlinks resolved (`:494-501`). Each publish is a new manifest object, so it is derived again (`use-ontology-insight.ts:189-196`) and handed to the map as a new graph.
3. **Map.** A new graph starts a new world build and cancels the one in flight (`use-topology-world-lifecycle.ts:422-429`). During the capability and element tiers the layout inputs change with every publish, so no build finishes. The first picture lands at 0.90 s (`all` 50,000); the final picture lands at about 25 s in one swap, with a 7,194 px jump, because above 2,000 concepts an arrival "lands without travel" (`ARRIVAL_GLIDE_CONCEPT_CEILING`, `morph/layout-morph.ts:12`). That jump is exactly the 2026-10-02 decision's falsifier ("a mark is seen to jump while documents arrive").
4. **Loaded.** The loaded manifest reaches a dozen whole-folder passes in one React commit (listed below), seen as 0.3–0.7 s tasks in `HomePage`, `useTopologyVaultReadModel`, `useOntologyInsight`, vault health and `markChangeBaseline`. The longest task after #3720 is 740 ms (`all` 50,000) and 222 ms (`key` 50,000).
5. **After load.** About 1.4 s after the swap a force simulation of every node and edge is built in one task (`use-topology-world-lifecycle.ts:370-375`, `model/layout/force-layout.ts:74-99`). In the app, Git is asked for the change date of every concept document: at `all` 50,000 that is 98 `git log` processes started at once (`use-vault-doc-freshness.ts:107-111`), and again for every later manifest. Panning paints 65–120 ms per frame at 50,000; zooming into a new step admits names world-wide (`discAirPx`).

## Inventory: what still happens all at once

Every row names the work, where it is, what it costs or would cost at 50,000, what it should do instead, and the slice that does it.

### Opening a folder

| Work | Evidence | Cost at 50,000 | Instead | Slice |
|---|---|---|---|---|
| Parse every file on the main thread, with a `structuredClone` of each document | `build-local-manifest.ts:372-440`, `:429` | Named in the 0.3–0.7 s tasks (lead's brief) | Parse in the vault-build worker; send documents to the page in messages of at most 2,000 | L5 |
| Re-aggregate everything read so far on every partial publish | `build-local-manifest.ts:715`, `:937`, `:443-541` | O(D log D + links) per publish, up to ten publishes | A running aggregate in the worker; a publish appends its batch, O(batch log D) | L5 |
| Decode every stored-row chunk (2,048 documents) with `JSON.parse` on the main thread on reopen | `tauri-vault-index-rows.ts:66-67`, `build-local-manifest.ts:749` | One parse of 2,048 full documents per chunk | Decode in the worker (strategy decision 6) | L5 |
| Derive a fresh insight object per node and edge for every manifest | `use-ontology-insight.ts:31-119` | 27,701 node and about 55,000 edge objects per publish at `all` 50,000 | Reuse the previous insight node when its derived stub is the same object (the derivation already reuses per-document facts, `derive-ontology-from-vault.ts:277-295`, `:532-554`) | L6a |
| Whole-folder passes on the loaded manifest, all in one commit: changeset against the baseline, dusty set, validation summary, health, concept facts, recent changes, summary-freshness candidates (sorted and joined into one string), folder shape, content counts, baseline snapshot with a synchronous `localStorage` write | `use-topology-vault-read-model.tsx:54`, `:124-128`, `:132`, `:139`, `:241-250`; `use-vault-health.ts:12-19`; `use-vault-validation.ts:15-28`; `use-recent-changes.ts:36-43`; `use-summary-freshness.ts:64-66`; `OntologyLiveBaselineInit.tsx:42`; `change-baseline-store.ts:112-120` | The 0.3–0.7 s tasks | Facts of the loaded manifest only, each in its own task after the map's first final frame, in the order the screen needs them | L6a |
| Git dates for every concept document, 512 paths per process, all processes at once, again for every manifest | `use-vault-doc-freshness.ts:70`, `:99-127`; `src-tauri/src/git/evidence.rs:24`, `:49` (an O(n²) duplicate check) | 98 concurrent `git log --max-count=3000` processes at `all` 50,000, 6 at `key`; on every save | One walk per `HEAD`, batches two at a time, after the map is fully final; a later manifest asks only `git diff` | L6b |
| Force simulation of every node and edge after every swap | `use-topology-world-lifecycle.ts:370-375`; `force-layout.ts:74-99` | One Graphology graph of 27,701 nodes and every edge, in one task | Built in 8 ms steps through the same slicer as the world | L2 |

### The map

| Work | Evidence | Cost at 50,000 | Instead | Slice |
|---|---|---|---|---|
| Every cluster laid out 4 times at 2,000 and 8 times at 20,000: up to 6 title passes and 4 member passes, twice (full and compact titles), each re-spreading every cluster centre | `flat-graph/layout.ts:626-646`, `:649-675`, `:723-792`; spread `:422-457` with an O(D²) pair scale at `:435-443` | Most of the 25 s to the final picture | Predict the title scale and the compact choice from cheap estimates, fix the domain centres and reserved discs once, lay out each cluster once; about 8 times less work, and each cluster final as it finishes | L1 |
| Nothing shows until the whole world swaps; every publish of the capability and element tiers restarts the build | `use-topology-world-lifecycle.ts:304-429` | Final picture at about 25 s, one swap, 7,194 px jump | Draw each cluster the moment it is final; frame the camera once on the predicted extent; tiers that do not change the layout inputs never touch the map | L2 |
| A folder whose read has no folder tiers rebuilds on quarter publishes | `build-local-manifest.ts:705-711`; the 2026-10-02 decision's dissent | Several full rebuilds | Above 2,000 map concepts the first useful map waits for the whole Markdown read; below, today's glide stays | L2 |
| Per frame, every cluster, item and element is planned, and each id costs about five string-keyed map lookups, before the on-screen test | `flat-graph/frame.ts:1264-1300`, `:1059-1108`, `:1127-1180`; `screenOf` `:450-475`; `loadInkAt` `:419-428` | 65–120 ms per frame (`paintDial`) | Cull whole clusters with a grid of their footprints; keep per-frame state in typed arrays by dense index; reuse each visible cluster's paths while the scale is unchanged. Nothing drawn changes | L3 |
| Name admission at a new zoom step takes candidates from the whole world, and `discAirPx` scans every disc per call | `flat-graph/names.ts:601-646`, `:691-1054`, `:782-795`; cache `:1115-1137` | The zoom spike named in the brief | Nearest-disc query through a grid (same result); element candidates only from clusters near the viewport; neighbouring steps prepared in idle slices; a step not ready yet shows the nearest ready step | L4 |
| The text-width memo grows for the life of the model | `flat-graph/frame.ts:52-58` | One entry per distinct name and font | Bounded at 4,096 entries (strategy, "Algorithms per hot path") | L4 |

### The Library

| Work | Evidence | Instead | Slice |
|---|---|---|---|
| Every wiki page's text kept in memory (`rawByStamp`, `pageTexts`) | `src/features/library/model/use-library-model.ts:260-317`, `:322-327` | Per-page facts kept, text dropped; the open page's text only | strategy S3 |
| Each batch re-judges every page read so far, folder half included, in one `useMemo` | `use-library-model.ts:322-345` | Judge from facts (`wikiPageFacts`, `wikiFolderJudgement` already exist in `mcp/src/library/wiki-folder.mjs:148`, `:202` since #3699); re-judge only changed pages | strategy S3 |
| The whole Library model rebuilt per hash publish, about 0.3 s at 50,000 sources | `use-library-model.ts:128-137`, comment `:164-165` | Rebuild only the rows whose hash arrived | strategy S3 (added here; it was not in S3's list) |
| The wiki search list renders every match | `src/views/library/ui/parts/index-column/LibrarySection.tsx:454-466`, `:1133` | Windowed like the shelf and the source list (`useWindowedRows`, `LibrarySection.tsx:443`, `LibraryShelf.tsx:99`) | Library rooms slice I1 (added here) |

The finding from the stopped planning pass is confirmed: the Library still reads and holds every page's text and judges the whole folder per batch. Since that pass, #3699 put per-page facts in MCP, and the restart-loop fix and the long-work seat have merged. S3 is now blocked only by #3712, which edits `LibraryQuestionDesk.tsx`.

### Search, the inspector and lists

| Work | Evidence | Instead | Slice |
|---|---|---|---|
| Global search normalizes every concept's title, display name, summary and id on every keystroke; an empty query sorts every concept | `src/widgets/global-search/lib/match.ts:94-101`, `:108-133` | Search keys normalized once per insight, at first open of the dialog; a keystroke only matches | L7 |
| Selecting a concept scans every node and edge five times: drawer model, connections, code locations, reach, domain usage | `src/views/home/model/inspector/use-node-datasheet-model.ts:146-153`, `:197-208`, `:217-220`; `src/views/home/lib/inspector/topology-ontology-drawer.ts:65-66` | One adjacency per edge list, built once and kept beside it; a selection reads its node's edges only, O(degree) | L7 |
| The docs tree renders every child of an open folder and sorts on every render | `src/widgets/docs-vault/ui/DocsVaultTree.tsx:219-221`, `:278` | Window the visible rows of the opened tree | L8 |
| The map's concept list windows its top-level rows only; an open branch renders whole | `src/widgets/topology-index-panel/lib/use-index-root-window.ts:20-24` | Window the visible rows of open branches | L8 |
| Search inside the app (Markdown) | FTS5, p95 limit 50 ms at 50,000 (strategy) | Keep | — |

### MCP

MCP replies are already bounded: `list_concepts` pages at 100 to 500 (`mcp/src/tools/read.mjs:91-98`), `find_evidence` and `find_neighbors` take limits (`:365-367`, `:526-531`), and `validate_wiki` judges from kept page facts (#3699). The one whole-folder step left is the stamp pass of every call, O(files) at about 0.2 s at 50,000, which record `2d359c0a` chose over a watcher; the strategy keeps it and so does this spec. MCP gets no slice.

## Target model

### Four rules

1. **Spine first, the rest on demand.** The map, lists and counts need the spine tier (strategy decision 2). Detail is read when a surface shows it; text only for the open document and for files being derived.
2. **One pass, final as it appears.** Any layout shown while a folder reads is decided once. A part appears in its final place and is never moved by a later part of the same open.
3. **Nothing whole in one task.** A pass over every document runs in a worker, or in 8 ms slices (`runStepsSliced`, `ui/world/run-steps-sliced.ts`), or only for the items a surface shows.
4. **Draw and name what is on screen.** Per-frame and per-zoom-step work is proportional to what is visible, not to the folder.

### The progressive one-pass cluster layout

This applies to a flat map above `ONE_PASS_CONCEPT_FLOOR = 2000` map concepts (the value of `ARRIVAL_GLIDE_CONCEPT_CEILING`). At or below it, today's fit runs unchanged and byte-equal, because it costs under a third of a second there (#3720: `key` 2,000 first picture 0.30 s) and the map's geometry contracts are written against it.

1. **Inputs fixed at the capability tier.** The prediction reads domains, capabilities and the elements each capability lists. Those are known once the capability tier is read, and in a one-shot open (a reopen from stored rows, or a folder read at once) the same subset is used. A streamed open and a one-shot open therefore land on the same picture, which `flat-graph/scene.ts:57-63` already promises.
2. **Predict the scale.** Each domain's footprint comes from `estimateFootprint` (O(items), `layout.ts:182-186`). The domain centres come from the existing domain ForceAtlas2 (`graphBasis`, `layout.ts:690-721`, run once). The fitted scale is solved by the same secant the title passes use (`layout.ts:656-665`), with estimated footprints in place of laid-out clusters: O(D) per iteration over 200 domains instead of every member. The full-versus-compact title choice (`layout.ts:642-645`) is made on the same estimates.
3. **Fix the centres and reserved discs.** `spreadDomains` (`layout.ts:422-457`) runs once on estimated footprints inflated by a margin. The margin is the 99th percentile of laid-out ÷ estimated footprint over the fixture set; L1 measures it and records it beside the constant. The O(D²) pair scale becomes a neighbour-grid query, like `separate.ts` above 96 bodies. Orphans get their corner from the predicted extent.
4. **Lay out each cluster once.** `layoutCluster` (`layout.ts:188-298`) runs once per cluster at the predicted scale, with `room` set to the reserved disc. A star that would end outside it is scaled into it with the existing `scaleStarTo` (`layout.ts:312-328`). The cluster is then final.
5. **Order.** Clusters are laid out nearest the camera's centre first, so the picture fills from where the person is looking.
6. **Late members.** Elements are fanned in closed form around their capability (`fanElements`, `layout.ts:484-492`), so element dots that arrive later appear without moving a capability. A cluster whose direct elements or late capabilities no longer fit its star re-lays out once, inside its reserved disc, and its members ease from their drawn positions (strategy decision 8). Nothing outside that cluster moves.
7. **A domain that arrives late** (a folder without the folder tiers) cannot be reserved for. Such a folder, above the floor, shows the reading line until the whole Markdown read ends, then builds once.

Cost: O(I·D² + D·iterations) for the prediction, then one `layoutCluster` per cluster, against today's up to 20 per cluster (`layout.ts:544-546`).

### Level of detail for drawing

The overview of `all` 50,000 draws 200 domain discs, 12,700 capability discs and, once zoomed in, 15,000 element dots. A crowded disc already shrinks but never below a countable dot (`flat-graph/marks.ts:87-91`). That rule stays: the first level of detail removes work, not marks.

- **Cull by cluster.** A uniform grid over cluster footprints gives the clusters that meet the viewport plus `CULL_PX`; only those are planned. Lights, segments, discs and dots of other clusters cost nothing.
- **Dense indexes.** Each layout gets one id-to-index table; positions, screen points, radii and inks for the frame live in `Float32Array`s by index. `screenOf` becomes arithmetic.
- **Cached cluster paths.** A visible cluster with no lit, hovered, selected, appearing or moving member keeps its disc and dot paths per scale. A pan reuses them; a zoom rebuilds them for visible clusters only.
- **Only if the frame budget is still missed** after L3 and L4: merge marks below one device pixel into their cluster's light at overview scales (conditional slice C1). That changes what the map draws, so it needs a decision record, a design verdict and a `reviewer` with the `map-marks` lens.

### Level of detail for names

- Domain titles and the folded-star budget already decide the overview (`names.ts:1019-1042`).
- Capability and orphan candidates stay world-wide, because their admission order decides which names stand. Each disc test becomes a nearest-disc query through a grid, giving the same answer as the full scan.
- Element candidates, which only exist once zoomed in (`elementSpacingPx >= elementNameSpacingPx`, `names.ts:617-618`), come only from clusters within one viewport of the screen. The cache key carries that cluster set, kept in an LRU of 8.
- After any admission, the steps above and below are prepared in idle slices. A step whose admission is not ready yet draws the nearest ready step's names, which fade by the existing name ink; it never blocks a frame.

### What a person sees at each stage

Targets are provisional until L0 measures today's figures (one dated revision allowed, as in the strategy). Below, "first open" means no stored rows; "reopen" means the app with its index.

**`key` shape, 50,000 files (about 3,000 map concepts among 47,000 pages).**

| Stage | Today | Target | What fills the screen |
|---|---|---|---|
| First frame after the pick | The map chrome and the reading line "Reading {read} of {total} files" (`messages/en/mapDial.json:15`) | Unchanged, within one frame | The reading line counts up |
| First useful map | Not measured (n.m.) | ≤ 2 s first open, ≤ 1 s reopen | Every domain disc and title in its final place; the camera framed once |
| Half final / fully final | n.m. | ≤ 2.5 s / ≤ 4 s first open; ≤ 1.5 s / ≤ 2 s reopen | Clusters appear from the centre outward, members fading in where they stay |
| Rest of the folder | The other 47,000 pages read while the map waits for its final swap | Read in the background; the map does not move | The reading line, Library counts and search results grow |
| Loaded | Facts arrive in one commit | Validation and health appear one after another after the map is fully final | The map's validation row appears when its count is known |

**`all` shape, 50,000 files (27,701 map concepts).**

| Stage | Today | Target | What fills the screen |
|---|---|---|---|
| First frame | 0.90 s to the first picture | ≤ 0.5 s | The reading line |
| Domains and capabilities read | Partial maps that are rebuilt and never finish | Only the reading line; no mark before its final place | The count climbs. The capability tier is 12,700 files, so this stage is as long as reading them |
| First useful map | Not reached before the final swap | ≤ 6 s first open, ≤ 2 s reopen | 200 domains in final places |
| Half final / fully final | One swap at about 25 s, 7,194 px jump | ≤ 8 s / ≤ 12 s first open; ≤ 2.5 s / ≤ 3 s reopen | Clusters fill in from the centre; element dots fade in at their fans as the element tier arrives |
| Per-frame movement | 7,194 px in one frame | ≤ 4 px; one camera framing during load | Nothing jumps |
| The 22,299 documents | Read while the map rebuilds | Read in the background; the map never changes for them | Library and search fill in |

**Never computed unless asked:** a page's text, except the open one (strategy S3); a concept's connections, code locations, reach and domain usage, until it is selected (L7); element names, until zoomed in, and only near the screen (L4); the drag simulation's force graph is built in slices, not in one task (L2); Git dates, until the map is fully final, then once per `HEAD` (L6b); the full-detail model, until opened (already gated, `.claude/rules/architecture.md`); search keys, until the search dialog opens (L7).

## Decisions

Each is made here; none waits on the owner.

1. **No mark before its final place.** Above `ONE_PASS_CONCEPT_FLOOR` map concepts, a first open draws a concept only where it will stay. Below it, today's arrival glide stays. This narrows decision `67579868` (2026-10-02, "marks gliding up to 2,000 documents and landing without travel above it"), whose own falsifier today's 7,194 px jump meets. L2 writes the decision record with `pnpm record:new`.
2. **One-pass layout above the floor, today's fit at or below it.** One constant, `ONE_PASS_CONCEPT_FLOOR = 2000`, beside the layout. It keeps every small-folder picture and geometry contract byte-equal, and puts the new algorithm only where its cost matters.
3. **Prediction inputs are the capability tier's.** Streamed and one-shot opens must give byte-equal positions; L1 gates it.
4. **Layout progress crosses slices as values.** L1 widens `LayoutSteps<T>` (`layout.ts:65`) to `Generator<FlatGraphProgress | void, T, void>`. `FlatGraphProgress` is declared in `flat-graph/types.ts` and carries a `FlatGraphLayout` holding only the finished clusters, whose `extent` is the predicted extent. It is yielded once when the centres are fixed and once per finished cluster. The `yield*` chain in `scene.ts` and `topology-world.ts` forwards it unchanged; L2 consumes it in the lifecycle.
5. **The camera frames once per open** on the predicted extent; arrival never refits it.
6. **Folders without folder tiers** above the floor wait for the whole Markdown read before their first useful map (Target model, step 7).
7. **The drawing level of detail is invisible first.** Culling, dense indexes and cached paths must leave the frame plan identical: L3 gates that the plan with culling equals the plan without it, mark for mark. Any change in what is drawn is conditional slice C1.
8. **The layout worker is deferred.** Strategy decision 5 placed the layout in a worker. After L1 the layout of `all` 50,000 is about 3 s of 8 ms slices (25 s ÷ 8, an estimate L1 measures). The worker is built (conditional C2) only if L0 shows panning during a load breaking the 50 ms rule. The vault-build worker (L5) stays as decided.
9. **Folder-wide facts come from the loaded manifest only.** Arrival publishes feed the map's derivation and nothing else. After the map's first fully final frame, facts run one per task in this order: validation summary (the map's row), concept facts, health, recent changes and dusty set, changeset and baseline, summary candidates.
10. **Git dates walk once per `HEAD`.** A new manifest with the same `HEAD` asks only `git diff`; batches run two at a time; the first walk waits for the map to be fully final.
11. **One adjacency per edge list,** a `WeakMap` keyed by the edges array in `src/shared/lib/graph/adjacency.ts` (new), used by every selection-time reader.
12. **No new copy.** The reading line and the shell's seat (long-work spec) are the only progress words.
13. **Budget rows.** L0 adds `first-picture`, `domains-final`, `half-final`, `fully-final`, `max-frame-move` and `load-camera-reframes` to `scripts/perf/budgets.json` with the targets above, and counts worker heaps in the web heap rows.
14. **Ownership against the strategy.** L5 is the strategy's S4 worker half; L1–L4 replace S5; S3, S6, S7, S8, S9 and S10 stay with the strategy. S3 also takes the per-publish Library model rebuild. Library rooms slice I1 takes the wiki search list. The lead adds a dated revision to the strategy spec saying so.

## Slices

Owners are Opus implementers. Days are budgets. Every new CI gate goes through `/gate-probe`. Every slice's pull request states steady memory, peak memory and composition at 50,000 (strategy). Measurements on the owner's Mac use `--port=3207` and a scratch `TMPDIR`, one installed-app run at a time.

| # | Slice and value | Owns | Reads | Acceptance (each can fail) | Budget |
|---|---|---|---|---|---|
| L0 | **Measure what a person sees.** Every stage above gets a number before anything changes | `scripts/perf/lib/page-probe.js`, new `scripts/perf/lib/map-progress.mjs` and its test, `scripts/perf/budgets.json`, `scripts/perf/lib/budgets.mjs`, `scripts/perf/perf-web-open.mjs`, `scripts/perf/perf-app-open.mjs`, `src/widgets/ontology-map/ui/loop/use-topology-map-instrumentation.ts`, their rows in `docs/DEVELOPMENT-CHECKS.md` | `lastDialFrame()` picks; `scripts/perf/lib/web-session.mjs` | `node --test scripts/perf/lib/map-progress.test.mjs`: on synthetic frame samples, a 100 px single-frame jump fails `max-frame-move`, and a mark that moves after appearing is not final. `pnpm perf:web-open -- --files=2000 --files=20000 --files=50000 --shape=key --shape=all --walk=map --profile` and `pnpm perf:app-open -- --files=20000 --files=50000 --shape=key --shape=all --walk=map` print every new row; the pull request carries the before table on main and the five largest functions of each remaining long task | 1.5 d |
| L1 | **One-pass progressive layout.** About 8 times less layout work; each cluster final when done | `src/widgets/ontology-map/flat-graph/layout.ts`, `separate.ts`, `types.ts`, new `reserve.ts`, their tests | `scene.ts`, `seed.ts`, `dial/types.ts` | `pnpm exec vitest run src/widgets/ontology-map/flat-graph`, with new gates: one `layoutCluster` call per cluster above the floor (today 4–8); no member outside its reserved disc over 200 seeded folders; streamed tier order and one-shot give byte-equal positions; time at 4N ÷ time at N ≤ 5; at or below the floor, positions byte-equal to today's; overlapping title blocks on the generated `all` 20,000 model ≤ 5 (#3710's figure). `pnpm exec playwright test tests/e2e/map/flat-graph/map-flat-graph-scale.spec.ts tests/e2e/map/first-map-fit.spec.ts` green. Independent `reviewer`; design verdict on before and after captures at `key` and `all` 20,000 and 50,000 | 3 d |
| L2 | **Clusters appear final, nothing jumps.** First useful map and fully final per the targets; 7,194 px → ≤ 4 px | `src/widgets/ontology-map/ui/world/**`, `src/widgets/ontology-map/dial/placement.ts`, `src/widgets/ontology-map/morph/layout-morph.ts`, `src/widgets/ontology-map/model/layout/force-layout.ts`, the decision record | L1's `FlatGraphProgress`; `flat-graph/frame.ts` (unchanged: it plans `layout.clusters`, `frame.ts:1264`) | `pnpm exec vitest run src/widgets/ontology-map/ui/world` with new gates: a superseded publish never removes a drawn final cluster; a late direct element re-lays out only its own cluster, eased; the camera target is set once per open; the force graph is built in steps of at most 2,000 nodes. `pnpm perf:web-open -- --files=20000 --files=50000 --shape=key --shape=all` and `pnpm perf:app-open` with the same flags meet `first-picture`, `domains-final`, `half-final`, `fully-final`, `max-frame-move` and `load-camera-reframes`. Frame-by-frame recording of the `all` 20,000 open on a static build (`/ui-proof`, motion class). Decision record narrowing `67579868`; independent `reviewer` | 3 d |
| L3 | **A frame costs what is on screen.** `paintDial` 65–120 ms → frame p95 ≤ 16.7 ms at `all` 50,000 | `src/widgets/ontology-map/flat-graph/frame.ts`, new `flat-graph/frame-index.ts` (cull grid and dense indexes), their tests | `marks.ts`, `motion.ts`, `attention.ts` | New vitest gates: for 20 camera states at 2,000 and 20,000 concepts, the plan with culling equals the plan without it, mark for mark; `screenOf` runs at most once per planned mark (today once per concept per frame). `pnpm exec playwright test tests/e2e/map/flat-graph/map-flat-graph-scale.spec.ts` green ("paints per drawn mark"). `--walk=map` of both perf commands at `all` 50,000 meets `frame-p95`. Dark-mode before and after screenshots attached. Independent `reviewer` | 3 d |
| L4 | **Zooming admits names without a spike.** No frame gap over 50 ms in the zoom walk at `all` 50,000 | `src/widgets/ontology-map/flat-graph/names.ts`, split into files under `flat-graph/names/` (it is 1,138 lines), their tests | `marks.ts`, `open-star.ts` | New vitest gates: on-screen admitted names equal world-wide admission for 20 camera states at 2,000 and 20,000; nearest-disc query equals the full scan on 10,000 random boxes; admission time at 4N ÷ time at N ≤ 5; a step not yet admitted returns the nearest ready step and does at most one 8 ms slice inside the frame; the width memo holds at most 4,096 entries. Zoom segment of `--walk=map` at `all` 50,000: longest frame gap ≤ 50 ms. Independent `reviewer` | 2 d |
| L5 | **Reading never freezes.** Folder reading leaves every long task (strategy S4, worker half) | `src/entities/docs-vault/lib/local-manifest/build-local-manifest.ts`, new `src/entities/docs-vault/worker/**`, `src/entities/vault-session/model/local-vault/use-local-vault.ts`, `src/shared/lib/vault-folder/tauri-vault-index-rows.ts` | `apply-vault-changes.ts`, `walk-vault.ts`, `src/shared/lib/scheduling/**` | Vitest: the worker's manifest equals the main-thread build on the existing build fixtures; each message carries at most 2,000 documents; a partial publish aggregates only its batch (call count). `pnpm perf:vault-open -- --files=50000 --shape=key --shape=all --check` (manifest from rows equals one from files). `pnpm perf:web-open -- --files=50000 --shape=key --shape=all --profile`: no long task names `buildMdEntry`, `aggregateBuild` or a message deserialization; `pnpm perf:app-open` with the same flags: frame gap ≤ 50 ms while reading. Windows path cases run in CI | 4 d |
| L6a | **Facts after the map.** The loaded-manifest commit stops being one 0.3–0.7 s task | `src/features/vault-ontology/model/**` except `use-vault-doc-freshness.ts`, `src/features/vault-ontology/ui/OntologyLiveBaselineInit.tsx`, `src/views/home/model/use-topology-vault-read-model.tsx`, `src/entities/knowledge-graph/lib/ontology-tree/change-baseline-store.ts` | `derive-ontology-from-vault.ts`, `src/shared/lib/scheduling/**` | Vitest call counts: during arrival publishes, health, validation, dusty, changeset and summary candidates run 0 times; on the loaded manifest each runs once and none runs in the task of the map's first fully final frame; after a one-file change, `derivationToInsight` allocates new objects only for the changed nodes. The `--profile` run at 50,000 shows no task over 50 ms in `HomePage`, `useTopologyVaultReadModel`, `useOntologyInsight` or `markChangeBaseline` | 2 d |
| L6b | **Git dates without a process storm.** 98 concurrent processes per save → none when `HEAD` is unchanged | `src/features/vault-ontology/model/use-vault-doc-freshness.ts`, `src-tauri/src/git/evidence.rs` | `src/shared/lib/git/tauri-git.ts` | Vitest: a new manifest with an unchanged `HEAD` makes 0 `gitPathsLastChange` calls and 1 `gitDiff`; at most 2 batches are in flight; the first walk starts only after the fully final signal. `cargo test --manifest-path src-tauri/Cargo.toml git::evidence` with a test that 512 distinct paths are kept in linear time. Windows CI green (process start costs more there) | 1 d |
| L7 | **The inspector and search read only what they show.** A selection reads O(degree) edges; a keystroke normalizes nothing | new `src/shared/lib/graph/adjacency.ts`, `src/views/home/lib/inspector/topology-ontology-drawer.ts`, `src/views/home/model/inspector/use-node-datasheet-model.ts`, `src/views/home/model/inspector/use-topology-inspector-state.tsx`, `src/widgets/ontology-map/ui/detail-panel/map-datasheet.ts`, `src/entities/knowledge-graph/lib/code-locations.ts`, `src/widgets/ontology-map/model/concept-reach.ts`, `src/widgets/ontology-map/model/domain-usage.ts`, `src/widgets/global-search/lib/match.ts`, `src/widgets/global-search/ui/GlobalSearch.tsx` | `use-full-detail-a1-model.ts` | Vitest: selecting a node of degree k reads at most k + 1 adjacency entries through a counting accessor (today every edge, five times); every reader's output equals its old output on the bundled sample and a generated 20,000 graph; search normalization runs once per node per insight, not per keystroke. `pnpm exec vitest run src/views/home/model/inspector src/widgets/global-search` green | 2 d |
| L8 | **Open folders and branches are windowed.** DOM rows stay under the window at any size | `src/widgets/docs-vault/ui/DocsVaultTree.tsx`, `src/widgets/docs-vault/lib/tree-order.ts`, `src/widgets/topology-index-panel/lib/use-index-root-window.ts`, `src/widgets/topology-index-panel/ui/TopologyIndexTreeRow.tsx` | `src/shared/lib/list-rows/use-windowed-rows.ts` | Vitest with 50,000 children in one open folder and one open branch: at most 120 rows in the DOM; the existing roving-focus and scroll-to-row tests stay green. `pnpm exec vitest run src/widgets/docs-vault src/widgets/topology-index-panel` | 1 d |
| L9 | **Reopen draws the final picture at once** (app). Fully final ≤ first concepts + one frame | `src/widgets/ontology-map/flat-graph/scene.ts`, new `flat-graph/stored-layout.ts` | `tauri-vault-index-rows.ts` (API unchanged), L1's layout inputs | Vitest: a stored layout is used only when the layout-input hash matches, and a changed domain re-lays out only its cluster; a row stays under 64 bytes per concept. `pnpm perf:app-open -- --files=50000 --shape=all` reopen meets `fully-final` ≤ 1.5 s. The Settings "Stored here" caption still describes the cache folder truthfully (read after #3712 merges) | 2 d |
| C1 | **Conditional: merge sub-pixel marks at overview.** Only if L3 and L4 leave `frame-p95` over budget | Planned again from L3's numbers | — | — | — |
| C2 | **Conditional: layout in a worker.** Only if L0 shows panning during a load breaking the 50 ms rule after L2 | Planned again from L0's numbers | — | — | — |

Coverage of the ask: each stage of opening is a budget row (L0) met by L1, L2, L5 and L9; drawing and name level of detail by L3 and L4; the Library by strategy S3 and rooms I1; search and the inspector by L7; lists by L8 and I1; MCP needs nothing (above). Memory: L5 and strategy S8 change what the page holds; every slice reports it.

## Order

- **Wave 1, now, in parallel.** L0, L1, L5 and L6b share no file. L1 can land before L0's numbers, because its gates are unit-level; L2 cannot.
- **Wave 2.** L2 after L1 and L0. L3, L6a and L7 in parallel with it; none shares a file with L2.
- **Wave 3.** L4 and L8. Strategy S3 once #3712 merges. L9 after L1, L2 and #3712.
- **Conditional.** C1 after L3 and L4; C2 after L2.
- At most four slices run at once, per the owner's rule of finishing before starting.
- Each slice is its own draft, merged with `pnpm pr:land`; no integration branch. L1 and L2 can merge separately: L1 alone already cuts layout work, and L2 alone changes no layout.
- L1, L2, L3 and L4 are algorithmic: each needs an independent `reviewer`.

## Visible changes

| Slice | What changes on screen | Needs |
|---|---|---|
| L1 | The arrangement of maps above 2,000 concepts: one pass at a predicted scale instead of a fixed point over passes, so clusters may sit slightly differently, and the compact-title choice may differ on some folders | Design verdict (Fable) on before and after at `key` and `all` 20,000 and 50,000 and the sparse 80-domain fixtures. The owner may overrule from those captures |
| L2 | Large first opens show the reading line until the domains' places are known, then clusters appear one by one in place; no swap glide and no jump; the camera frames once | Decision record (narrows `67579868`), design verdict, frame-by-frame `/ui-proof` recording on a static build. Taste call for the verdict: holding marks back until they are final versus provisional marks that move once. Recommended: hold back, because it keeps "nothing jumps" and the `key` wait is about a second |
| L3 | Nothing: the plan-equality gate proves it | Screenshots in the pull request |
| L4 | During a fast zoom, names of a new step may arrive a few frames later and fade in | Checked in L2's or L4's recording |
| L6a | The map's validation row and health-based offers appear just after the map is final, not in the same frame | Existing presence motion; no record |
| L7, L8 | Nothing | — |
| L9 | A reopened app shows the final picture at once | No record: positions are a derived fact from the vault, kept in the rebuildable index (strategy decision 4) |
| C1 | Sub-pixel marks drawn as their cluster's light at overview | Decision record, design verdict, `reviewer` with the `map-marks` lens |

## Risks

What a reviewer must check that tests will not catch:

- **Prediction error.** A margin too small packs stars into their discs; too large leaves air between clusters. The design verdict judges the picture, and L1 records the measured margin beside its constant.
- **Late members.** Real folders, unlike the generator, may give capabilities' elements only through `domain:`. The one eased re-layout per cluster must be watched frame by frame, not trusted from a unit test (`docs/DESIGN-SYSTEM.md`, "Motion": no single-frame jump).
- **Streamed versus one-shot equality** holds only if no input outside the capability-tier subset reaches the prediction. Fonts are one such input: the title widths measured before and after the product font arrives differ, as `flatGraphPins` already knows (`scene.ts:33`).
- **Engine determinism.** The prediction must give the same answer in V8 and JavaScriptCore; #3710 removed trigonometry from the domain order for that reason.
- **Cancellation.** With clusters already drawn, a superseded build must keep them; only a change of the domain set may clear them.
- **Worker transfer.** A structured-clone message is deserialized on the receiving thread; a manifest sent whole would be a new long task. The worker's heap is separate and the web heap rows must add it (L0).
- **WebKit worker support.** Module workers, transferred file handles and Next's worker bundling in this Next version must be checked in the installed app, not only in Chromium (`node_modules/next/dist/docs/`).
- **Windowed lists.** The browser's find-in-page cannot see rows outside the window; Atlas search must stay the way to find a row.
- **Git walk once per `HEAD`.** Is the walk's answer still right after a commit made outside Atlas? The `HEAD` key must be read on every manifest.
- **Owner taste.** "All motion very smooth" and "no jumps" are judged in the running app, frame by frame, not from budgets.
- **Parallel sessions.** `perf:app-open` runs one at a time; a `pkill` stops only its own port.

## Gaps

- Windows frames and memory are not measured anywhere (`footprint` and `vmmap` are macOS tools); Windows evidence is CI tests only.
- The Library graph is still built for the whole folder on each model change (`src/widgets/library-graph/ui/LibraryGraph.tsx:135`); strategy S6 covers opening a group, not this build.
- `WorldNode` and `WorldEdge` objects per concept and relation (`ui/world/topology-world.ts:604-725`) are not reduced here; strategy S8 and S11 own the page's memory.
- Search by meaning is budgeted by its own spec.

## Revisions

- 2026-11-20: first draft.
- 2026-12-19: status set to superseded. None of its TypeScript slice files exist; map layout moved to Rust (crates/map-layout cites this spec's 200 bound).
