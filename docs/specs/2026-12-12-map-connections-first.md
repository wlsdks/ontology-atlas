---
title: Map Connections First
doc_type: spec
status: historical
area: map
date: 2026-12-12
decisions: [25656ca0-4f3f-46c6-be09-6d64fcf86010]
---

# Map Connections First

The owner's ask (2026-12-12, translated): a map's value starts the moment its connections become
visible, not from its node count; plan by what to remove, against one concrete criterion. This
spec is the first slice: the Flat map at rest says which domains lean on which. **Criterion**:
within five seconds of the map coming to rest, without pointing, a person who has not seen the
folder says one true sentence "A depends on B" about two of its domains. Whatever on the resting
Flat map does not serve that sentence is replaced or removed here.

## Person and moment

Who: someone who already uses coding agents and has just had one build the map of their repository;
the owner is that person on Atlas's own folder (84 concepts, 4 domains). Moment: the Flat map
comes to rest after opening the folder, before any pointing. What they see: domain names, counts of
members, faint lines (captures
`/tmp/claude-0/s/575756568348/scratchpad/maplook/dogfood/en_topology@1440.png` and
`/tmp/claude-0/s/575756568348/scratchpad/maplook/sample/en_topology@1440.png`, 1440 wide, taken by
the lead 2026-12-12 with `pnpm ui:look`; working files, attached to the pull request). What
they do next is not observed. The state they want after Atlas: to know how the parts of their code
lean on each other, so the next change or the next agent prompt starts from that. The substitute
that wins today (owner's words): hand whole files to the agent and ask, read the README, or get by.
No newcomer walkthrough exists; criterion 1 records one before anything is built. Next served:
someone learning agents, on the website's `/sample`, who gets the same lines.

## Today

- A domain's caption at rest counts its members, "6 capabilities · 12 elements" (dogfood capture;
  `messages/en/mapDial.json:7`; `src/widgets/ontology-map/flat-graph/names/titles.ts:30-34`). Only a
  selected domain's caption names its reach, "Depends on N · Used by M", in partner domains
  (`titles.ts:154-161`; `docs/features/map/flat-dial.md:231-234`).
- When the layout is fitted to the name rows, resting captions draw only a stale count
  (`flat-dial.md:52-56`, `titles.ts:33`, `:44`): the 9-domain sample capture shows no caption.
- The bottom corner reads "Whole map · 84 concepts" (`messages/en/firstRunStarter.json:16`,
  `src/views/home/ui/map-readouts/TopologyScopeReadout.tsx:24-25`). The INDEX shows member counts per
  domain and "Code features on the map 7 / 90" sits bottom left (dogfood capture;
  `messages/en/mapAnalysis.json:8`).
- At rest the 40 strongest directed domain pairs draw as "thin, faint bowed arcs ... texture under
  the clusters" (`flat-dial.md:153-156`; budget token `app/styles/map-graph-tokens.css:65`), chosen
  strongest first (`src/widgets/ontology-map/flat-graph/marks.ts:110-129`). Width runs 1 to 1.2 px
  and alpha 0.16 to 0.3 by count (`map-graph-tokens.css:55-60`), in `--map-graph-arc` (`:116`,
  painted at `src/widgets/ontology-map/flat-graph/frame/paint.ts:424-426`). The key calls them
  "Depends on" (`TopologyScopeReadout.tsx:127`, `mapDial.json:4`).
- Measured on 2026-12-12 with a scratch count of `depends_on` in the two folders (not an Atlas
  command; criterion 5 makes the Atlas figures binding): the dogfood folder has 57 dependencies, 13
  between domains, over 5 directed domain pairs (weights 1 to 6); the sample (`samples/storefront`,
  125 concepts) has 55, 32 between domains, over 22 pairs (weights 1 to 3; 8 pairs carry 2 or more,
  14 carry one). In both, every pair fits the budget of 40, so the faint lines are all there is.
- A pointed or selected concept draws its own lines after 80 ms, tapering toward what it needs, in
  two inks (`flat-dial.md:170-195`); a domain draws one taper per partner and direction, widening by
  count (`flat-dial.md:210-223`, tokens `map-graph-tokens.css:105-107`). Resting lines give way while
  a set is lit (`flat-dial.md:167`). Recorded reasons (`relation_notes`) reach no line
  (`flat-dial.md:206-208`); the dogfood folder holds 170 of them, the sample none (scratch count).
- The resting map stays under 5 per cent coloured (0ab685d1, `map-flat-graph-achromatic-rest.spec.ts`).
- `/sample` draws the same map with no captions, key or scope line: it passes no labels
  (`src/views/sample-map/ui/SampleMapStage.tsx:70-80`).
- A codebase folder's rail holds ten destinations (dogfood capture;
  `src/shared/config/destinations.ts:136-160`, `messages/en/navRail.json:4-15`); the view switch
  offers Flat, Hex, 3D and Neural (decision 67943dd9).

## Patterns that already worked

1. **The diagram tube map** (Harry Beck, London, 1933; https://en.wikipedia.org/wiki/Tube_map).
   Mechanism: drop the faithful attribute the task does not need (distance) so the lines and their
   joins are the picture. Fails: riders trust the picture over reality and take longer routes
   (Guo, "Mind the map!", Transportation Research A 45(7), 2011). Borrowed: connections become the
   resting picture's subject and membership counts leave it. New: the drawn lines are counted
   relations an agent can query, so the picture can be checked against `domain_matrix`.
2. **Flow maps cut to the strongest flows** (Tobler, "Experiments in Migration Mapping by
   Computer", The American Cartographer 14(2), 1987, as summarised at
   https://escholarship.org/uc/item/5m77x40h). Mechanism: width carries volume and flows under a
   threshold are deleted, so the few that matter read first. Fails: many small flows that matter
   together vanish, and readers take the drawn set as the whole. Borrowed: top-N by count, width by
   count. New: the key says how many lines are hidden, and pointing at a domain still draws all of its.
3. **"Used by" under a name** (GitHub repository sidebar,
   https://docs.github.com/en/code-security/concepts/supply-chain-security/about-the-dependency-graph).
   Mechanism: a dependence count beside the name says how much rests on it before any click. Fails:
   a bare count becomes vanity, and it undercounts what it cannot see (private dependents).
   Borrowed: the reach line as the resting caption. New: it counts partner domains in both
   directions from the folder's own files, and the detail panel one press away lists them.

## Problem and alternatives

At rest the Flat map states sizes (member captions, a concept total) and draws its connections as
texture: a 1 px line at 16 to 30 per cent ink cannot say direction or weight, so the sentence
"A depends on B" needs a pointer on every domain. Asking the agent is easier than that, so the map
loses to its substitute at the first look. The request is the cause on screen; a second cause
sits in the data: 14 of the sample's 22 pairs rest on one relation, so lines can only be as
strong as what the folder records (Risk 1).

Ranked by what the person gets back for the cost: (1) readable resting lines plus reach captions,
the whole criterion for a token change, a caption source and copy; (2) the scope line naming
dependencies, cheap, same moment, bundled into (1); (3) removing Hex, 3D and Neural, which cuts
choice but not this moment, since the switch is closed at rest (both captures); (4) hiding
far destinations, same; (5) reasons on lines, high value but the sample has none; (6) first-arrival
light. (1) and (2) are this slice because they serve the criterion; (3) is next (Later).

- **Status quo**: costs nothing; fails the criterion by design (direction does not read at 1 px).
- **Brighten all 40**: two token edits; the sample's 22 near-equal lines become a hairball
  (`docs/DESIGN-SYSTEM.md:74`) and weights 1 to 3 still read alike. Lost on usability.
- **Capability lines at rest**: about 55 lines per folder; a hairball. Lost on usability.
- **A domain matrix beside the map**: exact, but a second surface to learn; it replaces the map
  rather than making it worth reading. Lost on value per cost.
- **Chosen**: the few strongest domain lines drawn in the same taper a pointed domain already
  draws, reach captions, a dependency scope line; nothing new to learn, local files only.

One-way choice for one decision record (first-contact positioning: what a newcomer reads first on
the map): the resting Flat map states connections, not sizes. It overturns the "at most 40 at
rest" link budget of 88b537fc that 38e33f2e kept, and the resting caption's membership count
(`flat-dial.md:29-31`); it keeps 0ab685d1 (achromatic rest) and 3f0bccbd (the INDEX still counts
members). Later 1 and 2 each need their own record.

## Flow

1. When the person opens a folder or returns to Map, Atlas assembles the Flat map as today and, at
   rest, draws at most 8 domain-to-domain lines: the directed domain pairs with the most
   `depends_on` relations, ties in today's order. Each is the taper a pointed domain draws, wide
   at the domain that depends and pointed at the one depended on, wider for more relations, in the
   neutral resting ink.
2. When the map is at rest, each domain's caption names its reach ("Depends on 1 · Used by 3",
   stale count after it), the bottom corner reads "Whole map · 57 dependencies, 13 between
   domains", and the key reads "Depends on · wider means more dependencies", adding how many lines
   are hidden when more than 8 pairs exist.
3. When the person points at a domain for 80 ms, Atlas lights every partner taper, including pairs
   hidden at rest, and the resting lines give way (today's behaviour).
4. When the person selects a domain, its caption row keeps the same reach line and the panel lists
   the partners with their relation counts (today's behaviour).
5. When the person reads a line they believe is wrong (the agent recorded a dependency the code
   does not have), they point at the capabilities of the depending domain until one's own line runs
   to the other domain, select it and correct it with Edit relations; when the file changes, Atlas
   recounts and the line thins or leaves.
6. When the folder records no dependency (the agent wrote none), Atlas draws no line, each caption
   reads "No dependency with another domain", the corner reads "Whole map · no dependency recorded
   yet", and the key drops its line entry.

## States

| State | Web (`/sample`) | macOS app (`/topology`) |
|---|---|---|
| Rest, 8 or fewer pairs (dogfood: 5) | Out of scope — the bundled sample has 22 pairs | All lines drawn; captions `mapDial.reachNeeds`, `mapDial.reachNeededBy`; corner `firstRunStarter.readout.scopeDependencies`; key `mapDial.keyDomainLines`. Next: point at a domain |
| Rest, more than 8 pairs (sample: 22) | 8 widest lines, no caption, key or corner (none drawn there today). Next: point or press a domain | 8 widest lines; key `mapDial.keyDomainLinesCut`; captions and corner as above |
| Rest, no dependency recorded | Out of scope — the sample records 55 | No line; captions `mapDial.reachNone`; corner `firstRunStarter.readout.scopeNoDependencies`. Next: Edit relations or ask the agent |
| Rest, crowded layout (captions rest) | No caption, as today | Captions show only `mapDial.stale`, as today; lines, corner and key still state connections |
| Pointing or selected | Lit tapers; resting lines give way (unchanged) | Same, plus the domain's reach line (unchanged) |
| Loading | `mapEntry.mapComing` (unchanged) | `mapDial.reading` (unchanged); lines draw as domains land |
| Error | `sampleMap.loadFailed`, Try again (unchanged) | `topology.widgetError.mapTitle`, Try again (unchanged) |
| Partial (a scoped realm) | Out of scope — `/sample` has no realm | `firstRunStarter.readout.scopePartial` and realm branches (unchanged) |
| Largest measured vault | 125 concepts, 22 pairs: 8 lines | Synthetic 20,000-file fixture: at most 8 lines; corner keeps `firstRunStarter.readout.synthetic` |
| Empty | Out of scope — the build fails on an empty sample (`read-sample-census.ts`) | First run, unchanged |

## Copy

Written to `messages/en/` and `messages/ko/`. `pnpm test:i18n:messages` requires the same keys in
ja and zh, so those two are added before this spec lands.

| Key | Where it appears | English |
|---|---|---|
| `mapDial.reachNeeds` (existing, now also at rest) | Domain caption | Depends on {count, number} |
| `mapDial.reachNeededBy` (existing, now also at rest) | Domain caption | Used by {count, number} |
| `mapDial.reachNone` (new) | Domain caption, no dependency either way | No dependency with another domain |
| `mapDial.keyDomainLines` (new) | Key row at rest, every pair drawn | Depends on · wider means more dependencies |
| `mapDial.keyDomainLinesCut` (new) | Key row at rest, pairs hidden | Depends on · wider means more dependencies · the {shown, number} widest of {total, plural, one {# line} other {# lines}} shown |
| `firstRunStarter.readout.scopeDependencies` (new) | Bottom corner, whole map | Whole map · {dependencies, plural, one {# dependency} other {# dependencies}}, {between, number} between domains |
| `firstRunStarter.readout.scopeNoDependencies` (new) | Bottom corner, none recorded | Whole map · no dependency recorded yet |

The builder deletes `firstRunStarter.readout.scopeFull` and `mapDial.keyDependency` once nothing
reads them; `mapDial.units` stays for the dial and realm
branches (`dial/label-marks.ts:176`, `dial/branches/marks.ts:122`).

## Edge cases

- **Zero**: Flow 6. A folder with no domain draws no line; the corner says 0 between domains.
- **One**: one dependency between two domains draws one line; "1 dependency, 1 between domains".
- **Largest measured**: the synthetic 20,000-file fixture (`pnpm perf:app-open`) draws at most 8
  lines. The figures are the ones `query_ontology` `domain_matrix` gives an agent, read once per
  edge list from the map's existing domain roll-up (bound by the parity contract), never per frame
  and never in a new whole-graph pass; `docs/specs/2026-11-29-app-logic-in-rust.md` moves that
  roll-up to Rust.
- **Ties at the cut**: no hidden pair is wider than a drawn one; order as `marks.ts:125`.
- **First run**: the first assembly (`flat-dial.md:351-356`) draws lines as domains land.
- **Hangul**: None — this slice takes no typed input; criterion 8 checks the Korean strings fit.
- **Moved, renamed or unreadable folder**: today's folder states; an unreadable file's relations
  are not counted, the same answer `domain_matrix` gives from that read.
- **Two edits at once**: an agent writing `depends_on` while the map is open; the next rebuild
  recounts, and a pair entering the top 8 replaces another on the existing ink fade.
- **Offline**: nothing leaves the computer; every figure comes from the folder's files.

## Out of scope

- Reasons on lines (`relation_notes`): Later 3; the sample has none to show.
- `related_to` and `is_a` at domain level: a domain line counts `depends_on` only (`flat-dial.md:151`).
- INDEX counts and the coverage chip: the navigator keeps membership scope (`DESIGN-SYSTEM.md`,
  Concept navigator), and the chip answers how much code is mapped, not what connects.
- `/sample`'s heading and a key row there: website first-contact copy needs its own record.
- Hex, 3D and Neural, and the rail: Later 1 and 2, each behind its own decision.
- When captions rest on a crowded layout: unchanged; the lines carry the criterion there.

## Acceptance criteria

1. **Baseline first.** Given the two captures above and three people who have not seen either
   folder, when each sees a still for five seconds, then their "A depends on B" sentences are
   tallied true or false against `query_ontology` `domain_matrix` and attached to the pull request
   before the build merges. Fails when the tally is missing. Check: pull request attachment.
2. **Recovery proof.** Given the dogfood folder and the sample at rest, 1440 wide, without pointing,
   INDEX, agent or files, when three new readers see each still for five seconds, then at least two
   per folder say one true "A depends on B" sentence and cite the line, more than in criterion 1.
   Fails otherwise. Check: installed-app walk, stills attached.
3. Given the sample at rest, when `window.__atlasMap.dial().budget` is read, then it reports
   shown 8 of the directed pairs `domain_matrix` lists (22 by the scratch count) and no hidden pair
   has more relations than a drawn one; the dogfood folder reports all of its pairs (5) shown.
   Check: `tests/e2e/map/flat-graph/map-flat-graph.spec.ts`.
4. Given either folder at rest, then each resting line is widest at the domain that depends, its
   midpoint ink clears 3:1 on the canvas ground, and the canvas stays under 5 per cent coloured.
   Check: `map-flat-graph-achromatic-rest.spec.ts` and a pixel probe in `map-flat-graph.spec.ts`.
5. Given either folder, then the corner's two figures equal the `depends_on` count and the sum of
   `domain_matrix` rows an agent gets for it, and each caption equals that domain's partner counts.
   Check: `tests/contract/analysis/domain-flow-parity.contract.test.ts`, `TopologyScopeReadout.test.tsx`.
6. Given the dogfood folder at rest, then Meaning layer's caption reads "Depends on 1 · Used by 3"
   and the key reads `mapDial.keyDomainLines`; on the sample it reads `mapDial.keyDomainLinesCut`
   with 8 and criterion 3's pair total. Check: `flat-graph/names/titles.test.ts`, `TopologyScopeReadout.test.tsx`.
7. Given a fixture with domains and no `depends_on`, then no line draws, Flow 6's two strings
   show and the key has no line entry. Check: `titles.test.ts`, `TopologyScopeReadout.test.tsx`.
8. Given `/ko/topology` and `/en/topology` at 1280 and 1440 for both folders, then no caption,
   corner or key text overlaps or is cut. Check: `pnpm ui:look` stills attached to the pull request.

## Risks

1. **The data is thin, not the drawing.** 14 of 22 sample pairs rest on one relation; lines are
   honest but say little. Probe: criterion 1 versus 2 per folder; if the sample fails while the
   dogfood folder passes, the next slice is construction (Later 5), not the map.
2. **Readers read a line backwards.** Width and place may read as "B leans on A". Design: the one
   taper a pointed domain already draws, and the key word "Depends on"; criterion 2 scores a reversed
   sentence false.
3. **Stronger lines bury the territory.** Eight brighter lines may hide where a domain ends, the
   falsifier of 0ab685d1. Design: lines fade into the cluster light and give way under attention;
   probe: in criterion 2's walk, ask one "which domain is X in" question per still.

## Later

1. Remove Hex and the 3D tree from the view switch; Neural after Later 7 brings its impact lighting into Flat (decision 1b909278).
2. Hide far destinations until the folder's first map exists (decision 7645e295).
3. Recorded reasons on lines without the dock; next when readers say "A depends on B" but not why.
4. One light along the drawn lines on first arrival; next only if criterion 2 readers miss them.
5. Concepts with no relation as an invitation to the agent; next if Risk 1 fires.
6. `related_to` between domains as dotted lines; next if readers ask why two domains look apart.
7. "Point at one concept and within 3 seconds see what shakes": impact rings and an A-to-B path.
8. The map growing while the agent first builds it.

## Owner question

None. Eight lines is decided: the sample has exactly eight pairs with two or more relations, and
Tobler-style filtering keeps the few that matter; reverse it with `--map-graph-rest-budget`.

## Revisions

- 2026-12-12: first draft.
- 2026-12-12: Later 1 keeps Neural until Later 7, because the planner review found Neural holds the only shipped impact lighting.
- 2026-12-12: the figures come from the existing TypeScript domain roll-up, memoised per edge list and bound to `domain_matrix` by the parity contract, because the app does not link the Rust graph crate and `/sample` has no Rust; moving them is the app-logic-in-Rust spec's slice 1.
- 2026-12-12: the owner pulled Later 1 (Hex and the 3D tree leave the view switch; Neural stays) and the selection part of Later 7 (Flat lights what depends on a selected concept, hop by hop) into the first slice's pull request; impact rings and an A-to-B path stay in Later 7. Criteria 1, 2 and 8 wait for the owner to run them or waive them in the pull request.
- 2026-12-12: the owner left criteria 1, 2 and 8 to the lead's judgment, and the lead waived them for this pull request: they need newcomers and stills this session cannot produce, and every visible change undoes cheaply (the budget token, Hex and 3D by address). Captures of the sample and this repository's map and an independent review stand in. Open: a resting line starts at its depending domain's member star, so beside the project disc it may read as leaving the project; starting it at the domain's own disc narrowed its middle below 3:1 on the repository's map, so the fix waits for the first criterion 2 walk.
- 2026-12-17: the owner retired the 3D tree outright, beyond Later 1; Hex stays off the switch and keeps working.
- 2026-12-19: status set to historical. Built: the Flat map's resting connections shipped; Hex and the 3D tree left the switch (2026-12-12, 2026-12-17).
- 2026-12-21: `TopologyScopeReadout.test.tsx` was removed in the rendered-test trim (decision e8d44581); the counts stay checked by `domain-flow-parity.contract.test.ts` and `titles.test.ts`.
