import { afterEach, beforeEach, describe } from "vitest";

import type { MapConcept, MapRelation } from "@/shared/lib/open-vault/view-layout/map-graph";
import { describeLastDialFrame } from "@/widgets/ontology-map/dial/frame/frame";
import type { DialFrameInput, DialLabels, DialModel, DialScene, Point } from "@/widgets/ontology-map/dial/dial-shapes";
import { paintFlatGraphFrame } from "@/widgets/ontology-map/flat-graph/frame";
import { F as frameState, framePlan } from "@/widgets/ontology-map/flat-graph/frame/state";
import { flatGraphScene } from "@/widgets/ontology-map/flat-graph/scene";
import { resolveFlatGraphTokens } from "@/widgets/ontology-map/flat-graph/tokens";
import type { OntologyMapTokens } from "@/widgets/ontology-map/tokens/read-map-tokens";

import frozenVault from "../../fixtures/map-vault/dogfood-graph.json";
import witnessedVault from "../../fixtures/map-vault/dogfood-graph-witnessed.json";
import { layOutFlatGraph } from "../flat-layout";
import { mapModelOf } from "../map-model";
import { productCssValue } from "./product-css";
import { silentContext } from "./silent-canvas";

/**
 * Frames of the Flat map painted one by one with no browser and no map round them: the frozen vault
 * laid out by the app's Rust code, a camera a test places, and what each frame drew.
 */

/** The canvas's own measure in these frames; the map's names are measured by the map. */
const FIXED_ADVANCE = (text: string) => text.length * 6;

const KINDS = new Set(["project", "domain", "capability", "element"]);
export const W = 1410;
export const H = 840;
export const FRAME_MS = 1000 / 60;

/**
 * The repository's own vault as `deriveOntologyFromVault` read it, frozen in fixtures: these verdicts
 * move with the map's code only, never with an edit to `docs/ontology/`. The second shape is the same
 * vault with the dependencies no import witnesses dropped.
 */
export function vaultModel(graph: typeof frozenVault): DialModel {
  const treeNodes: MapConcept[] = graph.nodes
    .filter((n) => KINDS.has(n.kind)).map((n) => ({ id: n.id, label: n.title, kind: n.kind as MapConcept["kind"] }));
  const treeEdges: MapRelation[] = graph.edges
    .map((e) => ({ source: e.from, target: e.to, relationType: e.type }));
  return mapModelOf(treeNodes, treeEdges);
}

export const TOKENS = resolveFlatGraphTokens(productCssValue);

/** The scene the map draws for `model`, laid out by the app's Rust code (`site-data layout`). */
export function placedScene(model: DialModel): DialScene {
  const { order } = model;
  return flatGraphScene(order, TOKENS.layout, layOutFlatGraph(model, TOKENS.layout));
}
export const LABELS: DialLabels = {
  units: (c, e) => `${c} capabilities · ${e} elements`, stale: (n) => `${n} stale`, orphans: (n) => `${n} unplaced`, more: (n) => `+${n}`,
  ring: () => "", reading: () => "", settling: () => "", linksShown: () => "",
};

export const SHAPES = [
  { name: "the frozen copy of the repository's own vault", graph: frozenVault },
  { name: "the same vault with its unwitnessed dependencies dropped", graph: witnessedVault },
].map(({ name, graph }) => {
  const model = vaultModel(graph);
  const scene = placedScene(model);
  return { name, model, scene, layout: scene.graph! };
});
/** The vault shape the tests read: the frozen copy, but while `alsoOnWitnessedShape`'s second run collects and runs. */
export let { model, scene, layout } = SHAPES[0]!;
export const readShape = (shape: (typeof SHAPES)[number]) => {
  ({ model, scene, layout } = shape);
};

/**
 * Collects `cases` on the frozen vault, then again in a describe on today's vault shape, whose tests
 * read that shape while they run: the open star's name placement is asked of both.
 */
export function alsoOnWitnessedShape(cases: () => void): void {
  cases();
  const witnessed = SHAPES[1]!;
  describe(`on ${witnessed.name}`, () => {
    beforeEach(() => readShape(witnessed));
    afterEach(() => readShape(SHAPES[0]!));
    readShape(witnessed);
    cases();
    readShape(SHAPES[0]!);
  });
}

/** A synthetic map of `domains` domains of `capsPer` capabilities with one to `2 * elsPer` elements each and a web of needs. */
export function syntheticModel(domains: number, capsPer: number, elsPer: number): DialModel {
  const nodes: MapConcept[] = [{ id: "project:p", label: "Project", kind: "project" }];
  const edges: MapRelation[] = [];
  const caps: string[] = [];
  for (let d = 0; d < domains; d += 1) {
    const domainId = `domain:d${d}`;
    nodes.push({ id: domainId, label: `Domain number ${d}`, kind: "domain" });
    edges.push({ source: "project:p", target: domainId, relationType: "contains" });
    for (let c = 0; c < capsPer; c += 1) {
      const capId = `capability:d${d}c${c}`;
      nodes.push({ id: capId, label: `Capability ${d} ${c} name`, kind: "capability" });
      edges.push({ source: domainId, target: capId, relationType: "contains" });
      caps.push(capId);
      for (let e = 0; e < 1 + ((c * 7 + d * 3) % (2 * elsPer)); e += 1) {
        nodes.push({ id: `element:d${d}c${c}e${e}`, label: `Element ${d} ${c} ${e}`, kind: "element" });
        edges.push({ source: capId, target: `element:d${d}c${c}e${e}`, relationType: "contains" });
      }
    }
  }
  caps.forEach((id, i) => {
    edges.push({ source: id, target: caps[(i * 37 + 11) % caps.length]!, relationType: "depends_on" });
    if (i % 3 === 0) edges.push({ source: id, target: caps[(i * 53 + 5) % caps.length]!, relationType: "depends_on" });
  });
  return mapModelOf(nodes, edges);
}

export type Mark = { x: number; y: number; r: number };
/** A domain's census and reach rows: one slot under its name. */
export const CAPTION_ROLES = new Set(["units", "status"]);

/**
 * A camera centred on `centreId` (the map's middle when null) of `world`'s map in the free map `free`,
 * at a zoom given per frame as a ratio of the scale that fits the map into `free`.
 */
export function cameraOn(centreId: string | null, worldKey: object, world = { model, scene }, free = { minX: 0, minY: 0, maxX: W, maxY: H }) {
  const { model: m, scene: sc } = world;
  const graph = sc.graph!;
  const e = graph.extent;
  const fit = Math.min((free.maxX - free.minX) / (e.maxX - e.minX), (free.maxY - free.minY) / (e.maxY - e.minY));
  const centre = centreId === null ? { x: (e.minX + e.maxX) / 2, y: (e.minY + e.maxY) / 2 } : graph.positions.get(centreId)!;
  const middle = { x: (free.minX + free.maxX) / 2, y: (free.minY + free.maxY) / 2 };
  const ctx = silentContext(FIXED_ADVANCE);
  return (zoomRatio: number, over: Partial<DialFrameInput>): DialFrameInput => {
    const scale = fit * zoomRatio;
    const toScreen = (x: number, y: number): Point => ({ x: middle.x + (x - centre.x) * scale, y: middle.y + (y - centre.y) * scale });
    return {
      ctx, dial: { model: m, scene: sc, overviewPadPx: { left: 0, right: 0, top: 0, bottom: 0 }, labels: LABELS }, worldKey,
      nodeScreen: (id) => { const p = graph.positions.get(id); return p ? toScreen(p.x, p.y) : null; }, toScreen, scale, zoomRatio,
      viewportWidth: W, viewportHeight: H, freeRect: free,
      mapTokens: { canvasBgNear: "#101014" } as unknown as OntologyMapTokens, dialTokens: {} as DialFrameInput["dialTokens"], labels: LABELS, evidence: null,
      hoveredNodeId: null, focusedNodeId: null, agentFocusNodeId: null, selectionPulse: null, appearOf: () => 1, hubCount: null,
      now: 0, reducedMotion: false, domainAppear: 1, elementLabel: (id) => id,
      ...over,
    };
  };
}

/** No mark to record: a call that reads only where the motion ends paints each frame without probing it. */
export const UNPROBED: ReadonlySet<string> = new Set();

/**
 * A frame nobody reads: two 60 Hz frames, the longest time one frame moves a mark or a name by
 * (`MARK_STEP_MAX_MS`), so the way to a settled picture costs half the frames and ends the same.
 */
export const UNREAD_FRAME_MS = 2 * FRAME_MS;

/**
 * Each drawn mark in `ids` per 60 Hz frame from `from` until the motion settles, the zoom easing from
 * `zoomFrom` to `zoomTo` over `zoomMs`. With no id to record, the frames are unread ones.
 */
export function framesUntilSettled(
  camera: ReturnType<typeof cameraOn>, over: Partial<DialFrameInput>, ids: ReadonlySet<string>, from: number, zoomFrom: number, zoomTo: number, zoomMs: number,
): { frames: Map<string, Mark>[]; end: number } {
  const frames: Map<string, Mark>[] = [];
  const read = ids.size > 0;
  const frameMs = read ? FRAME_MS : UNREAD_FRAME_MS;
  for (let i = 0, now = from; i < 400; i += 1, now += frameMs) {
    const t = Math.min(1, (now - from) / zoomMs);
    const zoom = zoomFrom * Math.pow(zoomTo / zoomFrom, (1 - Math.cos(Math.PI * t)) / 2);
    // An unread frame is planned but not painted: its plan is all the next frame starts from.
    const result = paintFlatGraphFrame(camera(zoom, { ...over, now, deferPaint: !read }), TOKENS);
    if (read) {
      const probe = describeLastDialFrame(W, H)!;
      frames.push(new Map([...probe.discs, ...probe.glyphs].filter((m) => m.id !== null && ids.has(m.id)).map((m) => [m.id!, { x: m.x, y: m.y, r: m.r }])));
    }
    if (t >= 1 && !result.branchMembersAnimating) return { frames, end: now };
  }
  throw new Error("the star never settled");
}

/**
 * Draws `over` at rest with no motion, as reduced motion does, for a picture that is only where the
 * motion a test reads starts from; returns the time of its last frame.
 */
export function drawnAtOnce(camera: ReturnType<typeof cameraOn>, over: Partial<DialFrameInput>, from: number, zoom: number): { end: number } {
  return framesUntilSettled(camera, { ...over, reducedMotion: true }, UNPROBED, from, zoom, zoom, FRAME_MS);
}

/**
 * Frames a settled map holds still for. A mark may still move after the motion reports settled, as a
 * selection makes room, and a map holds still at most two frames before moving again, so this asks three times that.
 */
export const STILL_FRAMES = 6;

/** What the last frame drew: each mark, each name and its ink, the plan's disc inks and the selection's name box. */
export function drawnState(): string {
  const p = describeLastDialFrame(W, H)!;
  return JSON.stringify([
    [...p.discs, ...p.glyphs].map((m) => [m.id, m.x, m.y, m.r]),
    [...p.texts, ...p.fadingTexts].map((t) => [t.id, t.role, t.box, t.alpha]),
    framePlan.discs.map((d) => d.ink),
    frameState.selectedNameBox,
  ]);
}

/**
 * Paints unread frames at a fixed `zoom` from `from` until the motion settles and the drawing holds
 * still, for a check that reads only the settled frame; returns its time.
 */
export function settleAt(camera: ReturnType<typeof cameraOn>, zoom: number, over: Partial<DialFrameInput>, from = 0): number {
  let still = 0;
  let was = "";
  for (let i = 0, now = from; i < 400; i += 1, now += UNREAD_FRAME_MS) {
    const moving = paintFlatGraphFrame(camera(zoom, { ...over, now }), TOKENS).branchMembersAnimating;
    const drawn = moving ? "" : drawnState();
    still = !moving && drawn === was ? still + 1 : 0;
    was = drawn;
    if (still >= STILL_FRAMES) return now;
  }
  throw new Error("the map never settled");
}

/**
 * Opens `domainId`'s star from the overview to `zoom`, then calls `press` for each of `ids`, going back
 * to the star between two, as a reader who walks its members does: the star opens once, not once a
 * member. `press` gets the time its press lands and returns the time it has painted up to.
 */
export function pressEachInStar(domainId: string, zoom: number, ids: readonly string[], over: Partial<DialFrameInput>, press: (id: string, camera: ReturnType<typeof cameraOn>, at: number) => number, opened: () => void = () => undefined): void {
  const camera = cameraOn(domainId, {});
  const star = { ...over, focusedNodeId: domainId };
  const rest = drawnAtOnce(camera, over, 0, 1);
  let now = framesUntilSettled(camera, star, UNPROBED, rest.end + FRAME_MS, 1, zoom, 600).end;
  opened();
  for (const id of ids) {
    now = press(id, camera, now + FRAME_MS);
    now = drawnAtOnce(camera, star, now + FRAME_MS, zoom).end;
  }
}

/** The fastest radius change between frames, in px per ms, and every frame in which two marks overlap past half a pixel. */
export function smoothness(frames: readonly Map<string, Mark>[]): { pxPerMs: number; worst: string; overlaps: string[] } {
  let pxPerMs = 0;
  let worst = "";
  const overlaps: string[] = [];
  frames.forEach((frame, i) => {
    const marks = [...frame];
    for (let a = 0; a < marks.length; a += 1) {
      for (let b = a + 1; b < marks.length; b += 1) {
        const [ia, ma] = marks[a]!;
        const [ib, mb] = marks[b]!;
        if (Math.hypot(ma.x - mb.x, ma.y - mb.y) < ma.r + mb.r - 0.5) overlaps.push(`frame ${i}: ${ia} x ${ib}`);
      }
    }
    if (i === 0) return;
    for (const [id, m] of frame) {
      const was = frames[i - 1]!.get(id);
      if (!was) continue;
      const speed = Math.abs(m.r - was.r) / FRAME_MS;
      if (speed > pxPerMs) {
        pxPerMs = speed;
        worst = `frame ${i}: ${id} ${was.r.toFixed(2)} -> ${m.r.toFixed(2)}`;
      }
    }
  });
  return { pxPerMs, worst, overlaps };
}

/**
 * Every drawn name in `ids` whose glyphs cross another name's or a disc or dot not its own, in the
 * last painted frame; a backed name draws on the canvas ground, so only another name crowds it.
 */
export function crowdedNames(ids: ReadonlySet<string>): string[] {
  const probe = describeLastDialFrame(W, H)!;
  const marks = [...probe.discs, ...probe.glyphs].filter((m) => m.id !== null && ids.has(m.id));
  const names = probe.texts.filter((n) => n.id !== null && ids.has(n.id));
  const crowded: string[] = [];
  names.forEach((n, i) => {
    const b = n.box;
    for (const m of marks) {
      if (m.id !== n.id && !n.backed && Math.hypot(Math.max(b.minX - m.x, 0, m.x - b.maxX), Math.max(b.minY - m.y, 0, m.y - b.maxY)) < m.r - 0.5) crowded.push(`${n.text} on ${m.id}`);
    }
    for (const o of names.slice(i + 1)) {
      if (Math.min(b.maxX, o.box.maxX) > Math.max(b.minX, o.box.minX) && Math.min(b.maxY, o.box.maxY) > Math.max(b.minY, o.box.minY)) crowded.push(`${n.text} on ${o.text}`);
    }
  });
  return crowded;
}

export type Probe = NonNullable<ReturnType<typeof describeLastDialFrame>>;

/** The probe once the map settles at each zoom with nothing selected. */
export function restingFrames(camera: ReturnType<typeof cameraOn>, zooms: readonly number[]): { zoom: number; texts: Probe["texts"]; discs: Probe["discs"] }[] {
  let now = 0;
  return zooms.map((zoom) => {
    framesUntilSettled(camera, {}, new Set(), now, zoom, zoom, FRAME_MS);
    now += 10_000;
    const { texts, discs } = describeLastDialFrame(W, H)!;
    return { zoom, texts, discs };
  });
}

/** Well inside the viewport, where a name has room on every side. */
export const INSET_PX = 160;

/** Each drawn disc's radius in the frame `camera` paints at `zoom` and `now`. */
export function radiiAt(camera: ReturnType<typeof cameraOn>, zoom: number, over: Partial<DialFrameInput>): Map<string, number> {
  paintFlatGraphFrame(camera(zoom, over), TOKENS);
  return new Map(describeLastDialFrame(W, H)!.discs.filter((d) => d.id !== null).map((d) => [d.id!, d.r]));
}

/** The free map beside the closed dock at 1280x800: narrow enough that a wide star opens at a low scale. */
export const NARROW_FREE = { minX: 324, minY: 112, maxX: 837, maxY: 728 };

/** Every name a frame painted, a name no longer admitted included while its ink runs out. */
export const paintedInks = () => inksOf(describeLastDialFrame(W, H)!);
export function inksOf(probe: Probe): Map<string, number> {
  return new Map([...probe.texts, ...probe.fadingTexts].map((t) => [`${t.role} ${t.id} ${t.side}`, t.alpha]));
}
