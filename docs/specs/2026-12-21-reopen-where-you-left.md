---
title: "Reopen the map where you left it"
doc_type: spec
status: draft
area: desktop
date: 2026-12-21
decisions: []
---

# Reopen the map where you left it

**In one minute.** Quit the installed app while looking at the map, start it again, and the map
opens on the same folder showing the same picture: the same selection, the same expanded parents,
lens and mode, and the same camera in the view the person was in (flat, Hex or Neural), with no
press. Slice 1 keeps one small record per folder in a file the app's Rust side writes beside the
folder grants, because web storage may not reach disk before Cmd+Q. It is read only after the
folder is verified and only on the bare map address. Whatever no longer exists is dropped alone,
quietly; the rest still applies.

## Person and moment

- **Who.** The core person (decision `1c8b10e1`): a developer who hands changes to Claude Code or
  Codex and wants to see the project's structure fast. Judged also for someone who opens Atlas
  every day (the owner's two-person rule).
- **Moment.** The second visit: yesterday they were reading one neighbourhood of the map, around
  the concept an agent had just changed. Today they start the app, land on the overview, then pan,
  zoom and search to find it again. The owner calls reopening there "quite important" (2026-12-21).
- **Remembered for.** Atlas opens where you were.
- **Two people.** First-time person: nothing is stored, so today's first map is unchanged. Daily
  person: zero presses to carry on; the Fit control returns to the whole map in one.
- **Observed.** Nothing beyond the owner's report. Criterion 8 records the installed-app walk.

## Today

No policy brief was read; `pnpm decisions:find` ran for "reading context", "arrival memory",
"restore selection", "camera viewport persist", "restart" and "last map". No decision record
holds the in-memory choice; it lives in prose and code.

- **The choice to overturn.** `docs/FEATURES.md:96-100`: the selected map concept and the Concepts
  search survive screen changes "in memory for the same opened folder handle; a different folder
  or an app restart starts a separate reading context". The reason,
  `src/shared/lib/navigation/route-arrival-memory-store.ts:1-5`: "a previous run's value would draw
  before the folder was verified". The memory is a `WeakMap` per folder handle
  (`src/shared/lib/navigation/map-reading-context.ts:27-41`).
- **Launch.** The window names no start address (`src-tauri/tauri.conf.json:14-29`), so it opens
  `/`. `RootEntryPage` holds a neutral frame until the restore is attempted
  (`src/views/root-entry/ui/RootEntryPage.tsx:37-48`). The restore
  (`src/entities/vault-session/model/local-vault/use-vault-choice.ts:311-473`) may stop at the
  launch chooser (`:344-347`), verifies the folder (`:350-384`), loads (`:409`), and sets
  `restoreAttempted` in `finally` (`:467-469`).
- **Inbound addresses.** The only one is `ontology-atlas://mcp?install=`, which opens a form
  (`src-tauri/src/app_shell/deep_link.rs:1-6`). No link or agent tool opens a concept at launch.
- **Address.** The map's keys are `HOME_QUERY_KEYS`
  (`src/shared/lib/navigation/screen-searches.ts:14-36`), each tagged global or vault-scoped in
  `tests/contract/routes/scope-registry.contract.test.ts:51-71`. The selection is `?p=`
  (`src/views/home/model/route-state/url-state.ts:273`); a path result is complete only with
  `mode=path` and both ends (`:275-286`).
- **Preferences already kept.** The map view (`atlas.appearance.view3d`, `atlas.appearance.hex-board`,
  `src/shared/lib/preferences/map-view-preferences.ts:7,17`), synced into the address by
  `useMapViewSync` (`src/views/home/model/route-state/use-map-view-sync.ts:16-27`). Library reopens
  its own tabs and document (registry `:280-297`; `src/views/docs-vault/lib/doc-tabs/use-open-doc-tabs.ts:50`).
- **A missing `?p=` toasts.** `deeplinkNotFound` fires for a slug the folder lacks, unless the slug
  resolved earlier in this run, which deselects quietly
  (`src/views/home/model/use-topology-vault-read-model.tsx:151-182`, deselect `:163-166`).
- **Concept sets.** `?constellation=` draws nothing by itself on a fresh load: the set's members
  are activated only by a press (`src/views/home/ui/map-readouts/TopologyCommandChrome.tsx:189-200`;
  `src/views/home/model/map-canvas/use-topology-exploration-lenses.tsx:53`).
- **Flat camera.** A world-space centre and a scale
  (`src/widgets/ontology-map/ui/loop/use-topology-map-instrumentation.ts:308-314`). The first
  frame snaps to the overview fit in `trySnapInitialCamera`, which skips while Neural is active; a
  camera showing no concept is rescued to the overview
  (`src/widgets/ontology-map/ui/world/lifecycle/use-topology-world-lifecycle.ts:275-332`).
- **Hex camera.** `{ R, ox, oy }` in screen pixels (`src/widgets/ontology-map/morph/hex-marks.ts:23-27`),
  first set to the rest fit of the room and re-rested when the room changes while nothing is
  selected (`src/widgets/ontology-map/ui/OntologyHexBoardMap.tsx:622-635`); it moves by drag
  (`:806`), wheel zoom (`:378`) and eased moves (`:851`). Board placement is kept per folder
  (`atlas.map.hex-board.v1:`), so board coordinates are stable between launches.
- **Neural camera.** The same 2D camera plus `yaw` and `pitch` on the dome runtime, created at
  the defaults (`src/widgets/ontology-map/model/dome-view/runtime.ts:258-273`) when the Rust
  answer arrives, with a first fit marked pending
  (`src/widgets/ontology-map/ui/frame-loop/topology-dome-frame-stage.ts:247-255`) and run at
  `:281-284`.
- **Quit.** Cmd+Q skips `ExitRequested` and cannot be prevented, so no page code runs; `Exit`
  lets running blocking work finish (`src-tauri/src/lib.rs:713-721`) for up to 3 s
  (`src-tauri/src/blocking.rs:1-12`). Folder grants persist as JSON in the app's data folder,
  written by Rust (`src-tauri/src/lib.rs:303-309`).
- **Web storage on WKWebView.** No documented bound on when localStorage reaches disk; developers
  report values lost after a quit or a process restart
  ([Apple forum 770747](https://developer.apple.com/forums/thread/770747),
  [742037](https://developer.apple.com/forums/thread/742037)). A headless browser is not WKWebView,
  so it cannot measure this.
- **Storage rule.** Atlas keeps beside the files "what it can rebuild or ask again: folder records
  and grants, preferences, the app's index"; "preferences live in localStorage"
  (`.claude/rules/local-first.md`, Layer 1 item 3 and "While writing code").

## Patterns that already worked

| Pattern | Mechanism and why it worked | How it fails | Atlas borrows |
|---|---|---|---|
| VS Code `window.restoreWindows`, default `all` (from a search summary of [the settings docs](https://code.visualstudio.com/docs/getstarted/settings); the page was not opened) | Reopens each workspace with its editors by default; nothing to press | [Issue 43524](https://www.github.com/Microsoft/vscode/issues/43524): a session lost after an update teaches people not to trust it | Restore by default, per folder, no prompt |
| Figma viewport ([plugin API](https://developers.figma.com/docs/plugins/api/figma-viewport/)) | A view is a centre and a zoom, small enough to store and compare | [A forum report](https://forum.figma.com/ask-the-community-7/figma-opens-on-empty-canvas-instead-of-my-content-58512): a file opens on an empty canvas and people think their work is gone | Centre and scale; Atlas's empty-view rescue answers the failure |
| Obsidian [Canvas view memory](https://community.obsidian.md/plugins/canvas-view-memory) plugin (listing seen, page not opened) | People added per-canvas viewport memory themselves | A plugin, so it is lost when the plugin breaks | Evidence of demand only |

New in Atlas's combination: the restored place waits for the folder's own verification, and each
part that no longer exists is dropped alone without an error.

## Problem and alternatives

The cause is structural, not a missing button: every memory of where the reader was lives in the
page's memory (`map-reading-context.ts:27`), so quitting erases it, and every launch draws the
overview. A camera alone would not fix it: the same coordinates over different expanded parents,
lens or mode are a different picture.

| Option | Value | Cost | Verdict |
|---|---|---|---|
| A. Status quo | none | the re-find on each launch | lost |
| B. A "Continue where you left off?" prompt | the person decides | one press per launch, a dialog before the map | lost: the owner asked for it to open there |
| C. The whole last address, every screen | other screens come back too | launching into heavy screens (Work status, Harness scans), a miss rule per screen | lost for slice 1; Later 2 |
| D. **Per folder, what decides the map's picture plus the camera of each view, in a Rust-written file** | the owner's scene, zero presses, survives Cmd+Q | one small file, one Rust command pair, four seams | **chosen** |
| E. As D, in localStorage | no Rust | the write may be lost at Cmd+Q, the owner's exact scene | lost |

**What the place holds.** Each `HOME_QUERY_KEYS` key, by what it does to the picture:

| Key | Registry | Class | Reason |
|---|---|---|---|
| `p` | vault-scoped | place | the selection and its focus frame |
| `open` | vault-scoped | place | expanded parents decide which members are drawn and where |
| `realm` | vault-scoped | place | the map is projected around the realm's root (`use-topology-graph-projection.ts:132`) |
| `c` | vault-scoped | place | the category filter narrows what is drawn (`use-topology-scene-controls.tsx:247`) |
| `pathFrom`, `pathTo` (`from`, `to`) | vault-scoped | place only when both are set with `mode=path` | a finished path is a result; one end is a pick half-made, an act |
| `mode` | global | place, except `path` without both ends | focus, path and health redraw emphasis |
| `impact` | global | place | upstream or downstream emphasis around the selection |
| `recent` | global | place | the recent-changes lens lights a window of concepts |
| `lens` | global | place | the workarounds lens over the flat map |
| `lensPlace` | vault-scoped | place | the place chosen in that lens, as `p` is the concept chosen on the map |
| `line` | vault-scoped | place | the line chosen in the lens of scopes tickets went beyond, by its two places |
| `hub` | vault-scoped | not stored | dormant: no reader (registry `:53`) |
| `pulse` | global | not stored | dormant: no reader outside `url-state.ts:300,402` |
| `constellation` | vault-scoped | not stored in slice 1 | the address alone draws nothing on a fresh load; Later 1 |
| `view` | global | preference kept elsewhere | the map-view preference already returns it |
| `index` | global | preference kept elsewhere | the panel's own preference; `?index=` is an explicit override |
| `create`, `workbench`, `edit`, `ask` | mixed | one-time act, never restored | each opens an editor, a create panel or an agent prompt |

**Decisions.**

- **Overturns** the restart clause of `docs/FEATURES.md:96-100`; the build rewrites that
  paragraph. The in-memory reading context stays for screen changes within a run. **Dissent kept:**
  the memory store's reason becomes criterion 4. **Falsifier:** in the owner's walk the reopened
  place reads as "why am I here", any frame draws the overview or another folder's place before
  the stored one, a restored camera shows no concept, or a quit within one second of the last move
  loses it.
- **Cameras, one per view:** the free camera, meaning the camera without a selection. Flat: centre
  and scale. Hex: the board point at the room's centre and `R` divided by the rest fit's `R`, so a
  different room keeps the same part of the board. Neural: the 2D camera plus `yaw` and `pitch`.
  With a concept selected the map shows its focus frame as any `?p=` address does; Escape returns
  to the stored free camera (decision `a047a703`).
- **Seams.** Flat: an initial camera into `trySnapInitialCamera`. Hex: the first rest at
  `OntologyHexBoardMap.tsx:627-629` and the re-rest at `:630-633`. Neural: set `yaw`/`pitch` at
  creation (`topology-dome-frame-stage.ts:249-255`) and use the stored camera in place of the first
  fit (`:281-284`). In all three, until the person's first gesture of the run, every automatic fit
  or re-rest lands on the stored camera instead.
- **When it applies:** each time a folder finishes opening (launch restore, launch chooser, recent
  list) while the address is still the bare map address, once per folder per run. Any query on the
  address, a waiting install link, or a press made while the folder was opening wins. The example
  is never stored or applied.
- **Misses, key by key:** a stored vault-scoped value the folder no longer holds is dropped alone
  and the rest applies: a restored `?p=` counts as resolved before, so it deselects without
  `deeplinkNotFound`; a missing `open` entry, `realm`, `c` or path end is dropped (a dropped path
  end drops both ends and `mode=path`). The build checks each reader; any that toasts or errors on
  a restored value gets the same quiet drop. A camera showing nothing is rescued to the fit.
- **Write rule.** The page sends the record to Rust 150 ms after the last input of a gesture
  (pointer up sends at once), with the camera's target, where it is heading, not where it is drawn;
  and 100 ms after the last change of a place key, so a held arrow key is one write. `pagehide` and `visibilitychange` to hidden send at
  once too. Rust writes `last-places/<format>/last-places.json` in the app's data folder beside the grants, through the
  blocking pool with a temporary file and rename, so `Exit`'s drain finishes a write in flight.
  Only a quit inside those 150 ms loses the last move.
- **Store.** Keyed by a SHA-256 hash of the folder's canonical absolute path, the folder record's
  identity, so the file names no path. The build adds one clause to `.claude/rules/local-first.md` ("While writing code"): the map's
  last place per folder lives in the app's data folder beside the grants, written by Rust, because
  web storage may not reach disk before Cmd+Q. It remains something Atlas can lose without loss.
- **Fit** clears the current view's stored camera. No setting in this slice (Later 6).

**First slice.** The record, its Rust read and write and its bound; the page's write rule; the
apply at the root entry before the map's first frame; the three camera seams; the quiet misses;
deletion with the folder record. Files a build touches: a new Rust module beside the grants with
two commands, `RootEntryPage.tsx`, `use-topology-vault-read-model.tsx`,
`use-topology-world-lifecycle.ts`, `OntologyHexBoardMap.tsx`, `topology-dome-frame-stage.ts`,
the map's props (initial camera in, rested camera out), `use-vault-choice.ts:291` (delete),
`.claude/rules/local-first.md`, `docs/FEATURES.md`.

## Flow

1. When the person pans or zooms any view with nothing selected, Atlas sends that view's camera
   target 150 ms after the last input; pointer up sends at once.
2. When the person changes a place key (selects, expands, enters a realm, picks a lens or mode,
   finishes a path), Atlas sends the place at once; the free camera stays as it was.
3. When the person presses Fit, Atlas clears the current view's camera.
4. When the app starts, Atlas shows the neutral frame and reads no record until the folder is
   verified and its contents are known.
5. When the folder has opened and the address is still bare, Atlas writes the stored place keys
   into the address, and the map's first frame in the preferred view uses that view's stored
   camera; until the first gesture, every automatic fit uses it too.
6. When a stored value is not in the folder, Atlas drops that value alone, without a toast; when
   the camera shows no concept, Atlas fits the whole map.
7. When the person removes the folder from the list, Atlas deletes its record.

## States

| State | Web | macOS app |
|---|---|---|
| First launch ever (no record) | Out of scope — the website opens no folder | Today's first run or overview; nothing written until a gesture or place change |
| Restore pending | Out of scope — as above | Neutral frame (`root-entry-neutral-frame`); the address stays bare |
| Folder opened, record present | Out of scope — as above | The stored picture in the preferred view at its stored camera; Fit returns to the whole map |
| One stored value gone | Out of scope — as above | That value dropped, the rest applied, no toast |
| Stored camera shows nothing | Out of scope — as above | Fit to the whole map (existing rescue) |
| Folder missing or unreadable | Out of scope — as above | Today's missing or permission screen; record unused, kept while listed |
| Two or more folders, launch asks | Out of scope — as above | Today's chooser on a bare address; the chosen folder's place applies |
| Folder removed from the list | Out of scope — as above | Record deleted |
| Preferred view has no stored camera | Out of scope — as above | That view's usual first framing; place keys still applied |
| The example | Out of scope — the website shows no example map here | Never stored or applied |
| Long task: a large folder still reading, or Neural's answer pending | Out of scope — as above | Today's opening pane and progressive map; the stored camera from the first frame; a value resolves when its concept arrives |

## Copy

None — no new sentence. The one sentence the restore could show, `deeplinkNotFound`, is
suppressed for a restored value.

## Edge cases

- **Zero:** no record, today's behaviour. **One concept:** cameras are stored like any other.
- **Record shape:** `{ v: 1, savedAt: <ms>, place: { <key>: <string> }, cameras: { flat?: { x, y,
  scale }, hex?: { bx, by, zoom }, neural?: { x, y, scale, yaw, pitch } } }`; only the keys the
  table marks as place; numbers finite, `scale` and `zoom` above 0, `pitch` within the dome's
  limits. Another `v`, a failed parse or an out-of-range field reads as no record.
- **Largest:** a record above 8 KB drops `open` first; the file keeps the eight newest records by
  `savedAt`, so it stays under 64 KB.
- **Hangul:** a Hangul slug round-trips through JSON and the address unchanged.
- **Folder moved or renamed on disk:** a new path is a new identity; the old record leaves with
  the old list row or by the eight-record bound.
- **Two writes at once:** one window; writes are queued in Rust, the last one wins.
- **Offline:** nothing leaves the computer.
- **Window on another display or resized:** flat and Neural keep the centre and scale; Hex keeps
  the board point and the zoom relative to the new rest.

## Out of scope

- **The screen quit on.** The owner's scene is the map; Later 2.
- **Concept sets (`constellation`).** Restoring one needs a resolver that activates the set from
  the address; Later 1.
- **A setting.** Fit is the way out; Later 6.
- **Any copy for the restore.** Silence is the design; a label would teach nothing.

## Acceptance criteria

1. **Apply rule.** Given a verified folder with a record, when the address is bare, no install link
   waits and the folder has not applied this run, the place applies; with any query on the address,
   a waiting install link, a second arrival, the example or an unverified folder, it does not; a
   one-ended path, `create`, `workbench`, `edit`, `ask`, `hub`, `pulse`, `constellation`, `view`
   and `index` are never in a stored place (`src/shared/lib/navigation/last-place.test.ts`, new).
2. **Record.** The Rust module writes by rename, reads back what it wrote, rejects an invalid or
   other-version record, keeps eight records, stays under 64 KB, and deletes a folder's record on
   request (its unit tests); removing a folder from the list calls that delete
   (`use-vault-choice` test).
3. **Restart, each view.** Given the faked app runtime on folder A, for flat, Hex and Neural in
   turn, when the person expands a parent, drags and zooms (Neural also turns), waits 200 ms and
   the page goes to the bare `/en/` (a stand-in for a restart), then the parent is still expanded
   and, from the first drawn frame on, the camera is within 2 CSS px of the stored centre on each
   axis and 1% of its scale (Neural also 0.01 rad of yaw and pitch); after Fit and another `/en/`,
   that view opens on its usual framing (`tests/e2e/map/camera/reopen-where-you-left.spec.ts`, new).
4. **Nothing early.** Given a record for folder A, when folder A is missing on disk, no address the
   page commits carries a stored key (recorded by an init script over `history`), no map canvas
   mounts, and the record remains; with two folders and ask-at-launch, the chooser shows on a bare
   address and the chosen folder's place applies only after the choice (same spec).
5. **Selection and explicit addresses.** Given a record with `p=X`, when the page goes to `/en/`,
   X is selected with its focus frame and Escape returns to the stored free camera within
   criterion 3's tolerance; when it goes to `/en/?p=Y`, Y is selected and no stored key appears in
   the address (same spec).
6. **Recovery.** Given a record whose `p`, one `open` entry and `realm` are gone, whose `lens` is
   valid, and whose camera lies outside the world, when the page goes to `/en/`, nothing is
   selected, the other `open` entries and the lens apply, no `deeplinkNotFound` toast appears, and
   at least one concept is on screen (same spec).
7. **Write rule.** Given the map at rest, when a wheel gesture ends, exactly one write reaches the
   Rust command within 150 ms ± one frame, carrying the camera target, and a selection sends one
   write at once (same spec, counting calls on the faked runtime).
8. **Installed-app walk.** On a build from this branch, open this repository's vault, expand a
   domain, select a concept, pan and zoom, and press Cmd+Q within one second of the last move;
   relaunch: the same picture and camera. Repeat in Hex and Neural. Captures before each quit and
   after each relaunch are attached to the pull request.

## Risks

1. **A visible jump, or a frame of the default framing before the stored camera**, because the
   progressive map refits as its world grows, Hex re-rests as the room is read, and Neural fits
   when its answer arrives. Action in slice 1: until the first gesture every automatic fit lands on
   the stored camera; criterion 3 samples from the first drawn frame in each view.
2. **The last move is lost at quit.** Action in slice 1: the Rust file, the 150 ms target write and
   the exit drain; residual loss is a quit inside 150 ms of the last input. Probe: criterion 8.
3. **The reopened picture confuses** ("where is the whole map?"), or a folder changed by agents
   lands in a neighbourhood that moved. Probe: the owner's walk after a day of agent edits; Fit is
   one press; Later 3 anchors the camera to a concept if this is seen.

## Later

1. Concept sets: activate a saved set from `?constellation=` on arrival, then store it; the next
   slice, since a person who quit inside a set gets the whole map back.
2. Built 2026-12-30: the app reopens on the screen it was quit on, after a walk quit from Work and
   came back to the map.
3. Anchor each camera to the concept nearest its centre, so a changed layout lands in the same
   neighbourhood; next if risk 3 is seen.
4. Keep a renamed concept selected by its UID; next when a rename loses a selection in practice.
5. The agent panel's open state; next with the agent panel's own redesign.
6. A setting "Open where I left off", on by default; next when a person asks to start fresh.

## Owner question

None. The owner asked for the map to reopen where they were looking; the screen-level restore is
Later 2 and reverses this choice by adding the destination to the same record.

## Revisions

- 2026-12-21: first draft.
- 2026-12-21: lead's review. The place now holds every key that decides the picture (table, one
  reason per key; a missing value is dropped alone); Hex and Neural cameras join slice 1 through
  named seams; the record moves from localStorage to a Rust-written file beside the grants with a
  150 ms target write, because Cmd+Q runs no page code and WKWebView's localStorage has no
  documented flush bound; criterion 8 quits within one second of the last move.
- 2026-12-21: review fixes. Records are keyed by a hash of the path, not the path; a change of place
  key is sent 100 ms after its last change, so a held arrow key is one write; only the listed place keys are stored or
  applied; a switch drops the last folder's concept keys before the next folder's place applies.
- 2026-12-22: Command Q now reaches Rust before the app ends (`src-tauri/src/app_shell/quit.rs`), so
  the "Quit" line under what was found holds for the Dock's Quit and a log out only.
- 2026-12-22: the places file moved to `last-places/<format>/` so a build of another format keeps
  its own (`docs/architecture/detail/persistence.md` 2.1).
- 2026-12-22: a folder returned to in the same run opens where this run left it, not on the overview;
  its place is applied at each arrival, not once per run. A switch drops every place key the last
  folder put on the address, its lens and mode included, and keeps a link pressed in the new folder. The rule holds on
  `/` and on the menu's Map alike, and `view` and `index` on an address no longer count as asking.
- 2026-12-25: the place chosen in the workarounds lens joined the place (`lensPlace`), so Back, the
  menu and a relaunch return to it. Within a run a door named Map now carries every place key, where
  it carried the selection alone and so closed the lens, path or area the person had left
  (`useMapAddress`).
- 2026-12-31: the line chosen in the lens of scopes tickets went beyond joined the place (`line`).
