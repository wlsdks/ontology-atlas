---
title: "Inspecting the Map from Outside — `window.__atlasMap`"
doc_type: runbook
status: current
area: map
---

# Inspecting the Map from Outside — `window.__atlasMap`

The map is a canvas with no DOM, so its state is invisible from outside unless it
is exported. A cursor, a frame rate or a rAF interval cannot tell a node drag
from a background pan; this hook can.

## How to Enable

`window.__atlasMap` is attached only when `e2e=1` is in the URL. **This is not a product API** —
without the query parameter, the object itself does not exist; even when present, it's just
a getter that reads refs at that moment, so frame cost is 0.

```
http://localhost:4173/ko/topology/?guides=off&e2e=1
```

Open it in a test browser that installs the faked app runtime
(`installDesktopRailRuntime`, `tests/e2e/desktop-rail-arrival-harness.ts`): in a
plain browser every app address, `/ko/topology` included, shows the page that
says Atlas runs in the installed app, with no map.

Implementation: Last effect in `src/widgets/ontology-map/ui/loop/use-topology-loop.ts`.

## Interface

### `nodes()` — What is where, and what can be dragged

```js
[{ id, kind, label, x, y, radius, draggable, hidden }]
```

- `x`/`y` — **CSS pixels** (mouse coordinate system). Since `screenToWorld`'s inverse function is calculated with the same
  camera, they cannot be misaligned.
- `radius` — **Screen radius.** Uses the same formula as the drawing side (`radiusForKind ×
  magnitudeScale × camera scale`). Overlaps cannot be counted without this value.
- `draggable` — **Is it in the simulation?** Grabbing requires passing `sim.hasNode()`, and
  if it fails, the press silently becomes a pan.
- `hidden` — Folded by density gate, not on screen.

### `edges()` — Where lines pass through

```js
[{ sourceId, targetId, kind, ax, ay, bx, by, controlX, controlY }]
```

- **Why control points are needed**: These edges are not straight lines but quadratic Beziers
  (`quadraticCurveTo`). Connecting only endpoints and counting intersections **counts intersections not on screen
  and misses those on screen** — the number is produced, so this error is silent.
- Edges touching folded subtrees are excluded. Same condition as the first gate in the draw loop.
- Consumer: `scripts/design/measure-graph-readability.mjs`.

### `interaction()` — Is what's being dragged a node or the background?

```js
{ kind: "node" | "pan" | "idle", nodeId }
```

Called **during** a drag. If it says `"pan"`, discard the measurement.

### `backing()` — Canvas backing size

```js
{ width, height, dpr }
```

Shows whether resolution capping **actually engaged** during interaction.

### `camera()` — Where the map is looking

```js
{ x, y, scale, width, height }
```

For verifying deep link landing, camera dive and FitView: a target can be right while the camera never moves.

### `panLimits()` — How far the map can be panned

```js
{ minX, minY, maxX, maxY }
```

The box the last frame held the camera's centre in, in `camera()` units, on the Flat map and in
Neural. A drag may leave it; the map springs back to it when the hand lets go. In
Neural a turn moves the box with the cloud, and at rest the box always holds the
place the camera stands, so letting go of a turn moves nothing. A canvas that changed
size moves the camera only when no concept would be left on it.

### `dome().grip` — Where a press turns Neural

```js
{ x, y, halfWidth, halfHeight } // or null with no dome to grip
```

The ellipse in canvas CSS pixels, from the same function the press asks (`domeGripEllipse`). A press
inside it turns the cloud, one outside it pans the map.

### `selection()` — What is selected

```js
{ nodeId, edge }
```

### `chips()` — The chip's **claim** vs. **reality**

```js
[{ parentId, claimedCount, expanded, shownChildren }]
```

A chip can say `+24` while one child is drawn; compare the two numbers.

## The Hex board: `window.__atlasHexBoard`

The Hex board draws on its own canvas and replaces `__atlasMap` while it is shown. Its probe, under
the same `e2e=1` gate, has one getter, `frame()`:

```js
{ offset: [x, y], cellPx, pitch, held: "pan" | "tilt" | "idle", tiles: { [id]: [x, y] } } // or null before the first paint
```

`offset`, `cellPx`, `pitch` and `tiles` are the last painted frame's, in fractions of a canvas CSS
pixel, so a test can follow a slow pan; the canvas's `data-frame` and each tile's `data-mark` round
to whole pixels. `held` is what the hand holds now. A tile's point is the centre of its raised face.

## How to use

```bash
pnpm build && node scripts/web/serve-built-folder.mjs --port=4173 &
node scripts/perf/perf-node-drag.mjs
```

The script opens a generated 3000-file folder, then a 31-file control, in a test browser on the faked app runtime (`--headless` runs it without a window). If a row does not say `node grabbed ✓`, discard that metric—the harness judges it itself.

**Readability** (crossings · overlaps) is a separate harness and requires no real input, so it is headless. It opens each of its folders in the same faked app runtime:

```bash
node scripts/web/serve-built-folder.mjs --port=4173 &
node scripts/design/measure-graph-readability.mjs
```

The layout is deterministic, so this metric can be used for regression testing. One run on 2026-11-28 (1512×900, after convergence; the two generated folders hold 300 and 3000 files of the `all` shape from `scripts/perf/gen-scale-vault.mjs`):

| Case | Visible nodes/edges | Crossings | Quality | Overlaps |
|---|---|---|---|---|
| Dogfood vault | 95 / 238 | 684 | 0.9737 | 0 |
| 300 files | 172 / 395 | 3987 | 0.9464 | 0 |
| 3000 files | 1663 / 3911 | 285610 | 0.9620 | 0 |

⚠️ **Do not read "cannot measure" as a perfect score.** If the density gate folds a subtree and all remaining edges share endpoints, crossings become fundamentally impossible—treating that as quality 1 would lead to the opposite conclusion that "larger vaults are better." Therefore, it emits `null` along with the reason.

**Why trust overlap 0** — because it distinguishes from the detector being idle. Since the calculation is a pure function outside the page (`scripts/lib/design/graph-readability.mjs`), you can feed in known answers, and `tests/contract/map/graph-readability.contract.test.ts` does exactly that.

Procedure and pitfalls: the `/ui-proof` guide `.agents/skills/ui-proof/guides/map-perf.md`.

## Final Gate

This hook and harness measure **Chrome**. The product surface is Tauri (WKWebView), so the engine differs. Once a prescription is confirmed in Chrome, you must re-test it in the installed app (`.claude/rules/surfaces.md`).
