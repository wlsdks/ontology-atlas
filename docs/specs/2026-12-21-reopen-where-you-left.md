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
opens on the same folder with the same concept selected and the same pan and zoom, with no press.
Slice 1 keeps one small record per listed folder in localStorage: the selected concept and the
flat map's camera. It is read only after the folder is verified and only when the app arrived on
the bare map address. If what was there is gone, the map opens on the whole map, quietly.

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
  (`src/shared/lib/navigation/map-reading-context.ts:27-41`), read by the rail
  (`src/app/providers/AppShell.tsx:264-267`).
- **Launch.** The window names no start address (`src-tauri/tauri.conf.json:14-29`), so it opens
  `/`. `RootEntryPage` holds a neutral frame until the restore is attempted
  (`src/views/root-entry/ui/RootEntryPage.tsx:37-48`). The restore
  (`src/entities/vault-session/model/local-vault/use-vault-choice.ts:311-473`) reads the stored
  folder record, may stop at the launch chooser when two or more folders exist (`:344-347`),
  verifies access and existence (`:350-384`), loads (`:409`), and sets `restoreAttempted` in
  `finally` (`:467-469`). Window size and position come back through `tauri-plugin-window-state`
  (`src-tauri/src/lib.rs:127-130`).
- **Inbound addresses.** The only one is `ontology-atlas://mcp?install=`, which opens a form
  (`src-tauri/src/app_shell/deep_link.rs:1-6`). No link or agent tool opens a concept at launch.
- **Address.** The selected concept is `?p=` (`src/views/home/model/route-state/url-state.ts:273`;
  registry row `p`, `tests/contract/routes/scope-registry.contract.test.ts:51`). `?open=` is the
  list of expanded parents (`:58`), not the selection.
- **View is already remembered.** The map view is a global localStorage preference
  (`atlas.appearance.view3d`, `atlas.appearance.hex-board`:
  `src/shared/lib/preferences/map-view-preferences.ts:7,17`); `useMapViewSync` writes it into the
  address on arrival and adopts a named view back into the preference
  (`src/views/home/model/route-state/use-map-view-sync.ts:16-27`).
- **Library already reopens its document.** Open tabs and the active document are stored per folder
  (`docsVault:openTabs:`, `docsVault:activeTab:`, registry `:280-297`) and read on mount
  (`src/views/docs-vault/lib/doc-tabs/use-open-doc-tabs.ts:50`).
- **A missing `?p=` toasts.** The map reports a slug it cannot find with the error toast
  `deeplinkNotFound`, unless that slug resolved earlier in this run, which deselects quietly
  (`src/views/home/model/use-topology-vault-read-model.tsx:151-182`, deselect `:163-166`).
- **Camera.** The flat map's camera is a world-space centre and a scale
  (`src/widgets/ontology-map/ui/loop/use-topology-map-instrumentation.ts:308-314`). The first
  frame snaps to the overview fit in `trySnapInitialCamera`; a camera that shows no concept is sent
  to the overview by `rescueCameraIfEverythingOffscreen`
  (`src/widgets/ontology-map/ui/world/lifecycle/use-topology-world-lifecycle.ts:275-332`). The hex
  board keeps its own camera (`src/widgets/ontology-map/ui/OntologyHexBoardMap.tsx:134`); Neural
  is drawn by three.js. No camera is stored anywhere.
- **Folder identity.** A folder record's identity is its absolute path
  (`src/entities/local-fs-handle/api/store.ts:29-32`); at most five are listed (`:13`); removing one
  goes through `forgetRecentLocalFsHandle` (`:127-144`), called from `use-vault-choice.ts:291`.
  `useVaultIdentityScope` keys persisted per-folder state by folder name, which its own file calls
  "display text, not identity"
  (`src/entities/vault-session/model/vault-source/use-vault-identity-scope.ts:26-32`).
- **Storage rule.** Atlas keeps beside the files "what it can rebuild or ask again: folder records
  and grants, preferences, the app's index"; preferences live in localStorage
  (`.claude/rules/local-first.md`, Layer 1 item 3 and "While writing code"). Per-folder view state
  already lives there under that reading: `atlas.map.hex-board.v1:` and `atlas.map.flat-rings.v1:`,
  each noted "view state, never meaning" (registry `:231-250`).

## Patterns that already worked

| Pattern | Mechanism and why it worked | How it fails | Atlas borrows |
|---|---|---|---|
| VS Code `window.restoreWindows`, default `all` (from a search summary of [the settings docs](https://code.visualstudio.com/docs/getstarted/settings); the page was not opened) | Reopens each workspace with its editors by default; nothing to press | [Issue 43524](https://www.github.com/Microsoft/vscode/issues/43524): a session lost after an update teaches people not to trust it | Restore by default, per folder, no prompt |
| Figma viewport ([plugin API](https://developers.figma.com/docs/plugins/api/figma-viewport/)) | A view is a centre and a zoom, small enough to store and compare | [A forum report](https://forum.figma.com/ask-the-community-7/figma-opens-on-empty-canvas-instead-of-my-content-58512): a file opens on an empty canvas and people think their work is gone | Centre and scale only; Atlas's existing empty-view rescue answers the failure |
| Obsidian [Canvas view memory](https://community.obsidian.md/plugins/canvas-view-memory) plugin (listing seen, page not opened) | People added per-canvas viewport memory themselves | A plugin, so it is lost when the plugin breaks | Evidence of demand only |

New in Atlas's combination: the restored place waits for the folder's own verification, and a
concept that no longer exists yields the whole map without an error.

## Problem and alternatives

The cause is structural, not a missing button: every memory of where the reader was lives in the
page's memory (`map-reading-context.ts:27`), so quitting erases it, and every launch draws the
overview. The substitute is panning and searching again each morning.

| Option | Value | Cost | Verdict |
|---|---|---|---|
| A. Status quo | none | the re-find on each launch | lost |
| B. A "Continue where you left off?" prompt | the person decides | one press per launch, a dialog before the map | lost: the owner asked for it to open there |
| C. Store the whole last address, every screen | other screens come back too | launching into heavy screens (Work status samples every 5 s, Harness scans), a check per destination, a missing slug per screen | lost for slice 1; Later 1 |
| D. **Per folder, the map's selection and flat camera, applied after verification** | the owner's scene, zero presses | one localStorage record, three seams | **chosen** |

**Decisions.**

- **Overturns** the restart clause of `docs/FEATURES.md:96-100`; the build rewrites that
  paragraph. The in-memory reading context stays for screen changes within a run. **Dissent kept:**
  the memory store's reason, "a previous run's value would draw before the folder was verified",
  becomes criterion 4. **Falsifier:** in the owner's walk the reopened place reads as "why am I
  here", any frame draws the overview or another folder's place before the stored one, or a
  restored camera shows no concept.
- **What comes back:** the selected concept (`?p=`) and the flat map's free camera, meaning the
  camera as it was without a selection. With a concept selected the map shows that concept's focus
  frame, exactly as an address with `?p=` does today; Escape returns to the stored free camera,
  which is what decision `a047a703` promises on deselect.
- **Not stored, by choice:** the view (already a global preference; a per-folder copy would fight
  `useMapViewSync`), the hex and Neural cameras (their own code), the screen, mode, path ends, lens,
  dialogs, palettes, drafts and agent turns.
- **When it applies:** each time a folder finishes opening (the restore at launch, the launch
  chooser, a pick from the recent list) while the address is still the bare map address, once per
  folder per run. Any query on the address, a waiting install link, or a press the person made
  while the folder was opening wins. The example is never stored or applied: it has no record.
- **Concept gone:** a restored `?p=` counts as resolved before, so a miss deselects quietly, with
  no `deeplinkNotFound` toast. **Camera shows nothing:** the existing rescue fits the overview.
- **Store:** localStorage, as per-folder view state under the reading the registry already uses;
  no rule edit. Keyed by a hash of the folder's absolute path, never by its name, so two folders
  named `ontology` do not share a place and no path text sits in a second store.
- **Fit** stores "no camera", so Fit followed by a restart opens on the overview. No setting in
  this slice (Later 6).

**First slice.** The record and its bound; the write after a gesture or a selection change; the
apply at the root entry before the map's first frame; an initial-camera input to
`trySnapInitialCamera`; the quiet miss; deletion with the folder record. Files a build touches:
`RootEntryPage.tsx` (apply before `HomePage` mounts), `use-topology-vault-read-model.tsx` (quiet
miss), `use-topology-world-lifecycle.ts` with the map's props (initial camera in, rested camera
out), `store.ts` or its caller `use-vault-choice.ts:291` (delete), one row in
`scope-registry.contract.test.ts`, and `docs/FEATURES.md`.

## Flow

1. When the person pans or zooms the flat map with nothing selected, Atlas writes the camera to the
   folder's record once it has rested 500 ms.
2. When the person selects or clears a concept, Atlas writes `selected`; the free camera stays as
   it was before the selection.
3. When the person presses Fit, Atlas writes `camera: null`.
4. When the app starts, Atlas shows the neutral frame and reads no record until the folder is
   verified and its contents are known.
5. When the folder has opened and the address is still the bare map address, Atlas replaces it
   with `?p=<selected>` when there is one, and the map's first frame uses the stored camera; until
   the person's first gesture, every automatic overview fit of this folder uses it too.
6. When the stored concept is not in the folder, Atlas clears the selection without a toast and
   keeps the stored camera; when that camera shows no concept, Atlas fits the overview.
7. When the person removes the folder from the list, Atlas deletes its record.

## States

| State | Web | macOS app |
|---|---|---|
| First launch ever (no record) | Out of scope — the website opens no folder | Today's first run or overview; nothing written until a gesture or selection |
| Restore pending | Out of scope — as above | Neutral frame (`root-entry-neutral-frame`); the address stays bare |
| Folder opened, record present | Out of scope — as above | Map at the stored camera, or `?p=` selected with its focus frame; Fit returns to the overview |
| Concept gone | Out of scope — as above | Map at the stored camera, nothing selected, no toast |
| Stored camera shows nothing | Out of scope — as above | Overview fit (existing rescue) |
| Folder missing or unreadable | Out of scope — as above | Today's missing or permission screen; record unused, kept while the folder is listed |
| Two or more folders, launch asks | Out of scope — as above | Today's chooser on a bare address; the chosen folder's place applies |
| Folder removed from the list | Out of scope — as above | Record deleted |
| Hex or Neural view (global preference) | Out of scope — as above | That view at its usual framing; `?p=` still restored |
| The example | Out of scope — the website shows no example map here | Never stored or applied |
| Long task: a large folder still reading | Out of scope — as above | Today's opening pane and progressive map; the stored camera from the first frame; the selection resolves when its concept arrives |

## Copy

None — no new sentence. The one sentence the restore could show, `deeplinkNotFound`, is
suppressed for a restored selection.

## Edge cases

- **Zero:** no record, today's behaviour. **One concept:** its camera is stored like any other.
- **Largest:** one record per folder, at most 1 KB; past eight records the oldest `savedAt` is
  removed, so this feature holds at most 8 KB of localStorage.
- **Record shape:** `{ v: 1, savedAt: <ms>, selected: <string of at most 512 characters> | null,
  camera: { x, y, scale } | null }`, with `x`, `y`, `scale` finite and `scale > 0`. Another `v`, a
  failed parse or an out-of-range field reads as no record and is overwritten. Key:
  `atlas.map.last-place.v1:` plus a 16-hex-digit hash of the absolute path.
- **Hangul:** a Hangul slug round-trips through JSON and the address unchanged.
- **Folder moved or renamed on disk:** a new path is a new identity; the old record leaves with
  the old list row or by the eight-record bound.
- **Two edits at once:** single-instance keeps one window; the last write wins.
- **Offline:** nothing leaves the computer.
- **Window on another display or resized:** the stored centre stays centred; the scale is kept.

## Out of scope

- **The screen quit on.** The owner's scene is the map; Later 1.
- **Hex board and Neural cameras.** Separate camera code each; Later 2.
- **Mode, path ends, lens and index fold.** Each needs its own miss rule; Later 3.
- **A setting.** Fit is the way out; Later 6.
- **Any copy for the restore.** Silence is the design; a label would teach nothing.

## Acceptance criteria

1. **Apply rule.** Given a verified folder with a record, when the address is bare, no install link
   waits and the folder has not applied this run, the place applies; with any query on the address,
   a waiting install link, a second arrival, the example or an unverified folder, it does not
   (`src/shared/lib/navigation/last-place.test.ts`, new).
2. **Record.** Writes match the shape above; an invalid or other-version record reads as none; the
   key holds no path text; a ninth folder removes the oldest record; removing a folder from the
   list deletes its record (same test file, plus a `scope-registry.contract.test.ts` row with
   `provenBy`).
3. **Restart, browser.** Given the faked app runtime on folder A, when the person drags and zooms
   the flat map, waits 600 ms, and the page goes to the bare `/en/` (a stand-in for a restart), then
   from the first drawn frame on `__atlasMap.camera()` is within 2 CSS px of the stored centre on
   each axis and within 1% of its scale; after Fit and another `/en/`, the map opens on the overview
   (`tests/e2e/map/camera/reopen-where-you-left.spec.ts`, new).
4. **Nothing early.** Given a record for folder A, when folder A is missing on disk, no address the
   page commits carries `?p=` (recorded by an init script over `history`), no map canvas mounts,
   and the record remains; with two folders and ask-at-launch, the chooser shows on a bare address
   and the chosen folder's place applies only after the choice (same spec).
5. **Selection.** Given a record with `selected: X` and a free camera, when the page goes to
   `/en/`, `?p=X` is set and X's focus frame shows; Escape returns the camera to the stored free
   camera within criterion 3's tolerance (same spec).
6. **Recovery.** Given a record whose concept is gone and whose camera lies outside the world, when
   the page goes to `/en/`, nothing is selected, no `deeplinkNotFound` toast appears, and at least
   one concept is on screen (same spec).
7. **Explicit wins.** Given a record with `selected: X`, when the page goes to `/en/?p=Y`, Y is
   selected and X never appears in the address (same spec).
8. **Installed-app walk.** On a build from this branch, open this repository's vault, select a
   concept, pan and zoom, wait 1 s, quit with Cmd+Q and relaunch: the same selection and camera.
   Captures before the quit and after the relaunch are attached to the pull request.

## Risks

1. **A visible jump, or a frame of the overview before the stored camera**, because the progressive
   map fits the overview each time its world is rebuilt. Action in slice 1: the stored camera
   replaces every automatic overview fit until the first gesture; criterion 3 samples from the
   first drawn frame.
2. **The record never reaches disk before the quit.** WebKit may flush localStorage late, and Cmd+Q
   may land inside the 500 ms rest window. Action in slice 1: write on rest, not on quit, so a map
   at rest is already stored; probe: criterion 8. If it fails, the next step is a Rust-side write
   on the window's close event.
3. **The reopened place confuses** ("where is the whole map?"), or a folder changed by agents lands
   in a neighbourhood that moved. Probe: the owner's walk after a day of agent edits; Fit is one
   press; Later 4 anchors the camera to a concept if this is seen.

## Later

1. Reopen the screen quit on, through each destination's own arrival; next if a walk shows people
   quitting off the map and expecting to return there.
2. Hex board and Neural cameras; next when the owner reports them missing.
3. Mode, path ends, lens and index fold, each with a quiet miss; next on a request.
4. Anchor the camera to the concept nearest the centre, so a changed layout lands in the same
   neighbourhood; next if risk 3 is seen.
5. Keep a renamed concept selected by its UID; next when a rename loses a selection in practice.
6. A setting "Open where I left off", on by default; next when a person asks to start fresh.
7. The agent panel's open state; next with the agent panel's own redesign.

## Owner question

None. The owner asked for the map to reopen where they were looking; the screen-level restore is
Later 1 and reverses this choice by adding the destination to the same record.

## Revisions

- 2026-12-21: first draft.
