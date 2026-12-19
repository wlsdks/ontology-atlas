import { afterEach, describe, expect, it, vi } from "vitest";

import type { DialFrameInput, DialModel, Point } from "../dial/dial-shapes";
import type { MapConcept, MapRelation } from "@/shared/lib/open-vault/view-layout/map-graph";
import { mapModelOf } from "../../../../tests/helpers/map-model";
import { W, H, FRAME_MS, vaultModel, TOKENS, placedScene, LABELS, model, scene, cameraOn, UNREAD_FRAME_MS, framesUntilSettled, STILL_FRAMES, settleAt } from "../../../../tests/helpers/map-motion/flat-frames";
import { silentContext } from "../../../../tests/helpers/map-motion/silent-canvas";
import { clearDialFrame, describeLastDialFrame } from "../dial/frame/frame";
import { cachedGraphAttention } from "./attention";
import { eachDrawnExitTag, paintFlatGraphFrame } from "./frame";
import { plateOf, setTagEdge, standTag } from "./frame/exit-tag-place";
import { type ExitTag, exitedShare } from "./frame/exit-tags";
import { F as frameState, framePlan } from "./frame/state";
import { FLAT_MOTION } from "./motion";
import { storefrontOntology } from "@/tests/helpers/ontology-through-rust";
import frozenVault from "../../../../tests/fixtures/map-vault/dogfood-graph.json";

const STOREFRONT_ONTOLOGY = await storefrontOntology();

afterEach(() => clearDialFrame());

/** Glyph width per em of a font a sixth wider than the 0.6 em the map measures without a canvas, as a wider system font sets it. */
const WIDE_EM = 0.7;

/**
 * Six domains of six capabilities with three elements each, every domain's hub needing three of its
 * siblings, one capability of the next domain and two siblings' elements, and needed by two siblings:
 * a hub lights five far ends in its own domain, whose names carry long titles.
 */
const HUB_DOMAINS = ["orders", "catalog", "payments", "shipping", "returns", "inventory"];

function hubModel(): DialModel {
  const names = HUB_DOMAINS;
  const nodes: MapConcept[] = [{ id: "project:p", label: "Atlas", kind: "project" }];
  const edges: MapRelation[] = [];
  const cap = (d: number, c: number) => `capability:${names[d % names.length]}-${c}`;
  names.forEach((name, d) => {
    nodes.push({ id: `domain:${name}`, label: name, kind: "domain" });
    edges.push({ source: "project:p", target: `domain:${name}`, relationType: "contains" });
    for (let c = 0; c < 6; c += 1) {
      nodes.push({ id: cap(d, c), label: c === 0 ? `${name} hub` : `${name} step ${c} named at length`, kind: "capability" });
      edges.push({ source: `domain:${name}`, target: cap(d, c), relationType: "contains" });
      for (let e = 0; e < 3; e += 1) {
        nodes.push({ id: `element:${name}-${c}-${e}`, label: `${name}-${c}-${e}`, kind: "element" });
        edges.push({ source: cap(d, c), target: `element:${name}-${c}-${e}`, relationType: "contains" });
      }
    }
    const needs = [cap(d, 1), cap(d, 2), cap(d, 3), cap(d + 1, 1), ...[1, 2].flatMap((c) => [0, 1, 2].map((e) => `element:${name}-${c}-${e}`))];
    for (const to of needs) edges.push({ source: cap(d, 0), target: to, relationType: "depends_on" });
    for (const c of [4, 5]) edges.push({ source: cap(d, c), target: cap(d, 0), relationType: "depends_on" });
  });
  return mapModelOf(nodes, edges);
}

it("names each far end of a selected capability inside its domain whenever a side of it is clear of names and of discs not its own, its text set wider", () => {
  // The map measures a name on a canvas the document makes; a stand-in document hands it one set wider.
  vi.stubGlobal("document", {
    createElement: () => ({ getContext: () => silentContext((text, font) => text.length * Number.parseFloat(font.split(" ")[1] ?? "10") * WIDE_EM) }),
  });
  try {
    const wide = hubModel();
    const names = HUB_DOMAINS;
    const world = { model: wide, scene: placedScene(wide) };
    const P = TOKENS.paint;
    const unnamed: string[] = [];
    for (const [id, cap] of [...wide.capabilityById].filter(([x]) => x.endsWith("-0"))) {
      const farEnds = [...cachedGraphAttention(wide, id, true).named].filter((x) => x !== id && wide.capabilityById.get(x)?.domainId === cap.domainId);
      if (farEnds.length === 0) continue;
      const partner = id.replace(/([^:]+)-0$/, (_, name: string) => `${names[(names.indexOf(name) + 1) % names.length]}-1`);
      for (const [zoom, free] of [1.7, 1.8, 1.85, 1.9, 1.95, 2, 2.1, 2.2].flatMap((z) => [{ minX: 0, minY: 0, maxX: W, maxY: H }, { minX: 0, minY: 0, maxX: W - 380, maxY: H }].map((f) => [z, f] as const))) {
        const camera = cameraOn(id, {}, world);
        const before = framesUntilSettled(camera, { focusedNodeId: partner, freeRect: free }, new Set(), 0, zoom, zoom, FRAME_MS);
        framesUntilSettled(camera, { focusedNodeId: id, freeRect: free }, new Set(), before.end + FRAME_MS, zoom, zoom, FRAME_MS);
        const { texts, discs } = describeLastDialFrame(W, H)!;
        for (const end of farEnds.filter((x) => !texts.some((t) => t.id === x && t.role === "capability"))) {
          const disc = discs.find((d) => d.id === end);
          if (!disc) continue;
          const w = wide.capabilityById.get(end)!.label.length * P.capNamePx * WIDE_EM;
          const h = P.capNamePx;
          const x = disc.r + P.nameGapPx;
          const rise = P.capNamePx + P.namePadPx * 2;
          const pad = P.namePadPx * 2;
          const box = (left: number, top: number) => ({ minX: disc.x + left - pad, maxX: disc.x + left + w + pad, minY: disc.y + top - pad, maxY: disc.y + top + h + pad });
          const sides = [box(x, -h / 2), box(-x - w, -h / 2), box(-w / 2, x), box(-w / 2, -x - h), ...[-rise, rise].flatMap((dy) => [box(x, dy - h / 2), box(-x - w, dy - h / 2)])];
          const clear = sides.some((b) => b.minX >= free.minX + P.frameMarginPx && b.maxX <= free.maxX - P.frameMarginPx && b.minY >= free.minY + P.frameMarginPx && b.maxY <= free.maxY - P.frameMarginPx
            && !texts.some((o) => Math.min(b.maxX, o.box.maxX) > Math.max(b.minX, o.box.minX) && Math.min(b.maxY, o.box.maxY) > Math.max(b.minY, o.box.minY))
            && !discs.some((d) => d.id !== end && Math.hypot(Math.max(b.minX - d.x, 0, d.x - b.maxX), Math.max(b.minY - d.y, 0, d.y - b.maxY)) < d.r));
          if (clear) unnamed.push(`${end} with ${id} selected after ${partner} at zoom ${zoom}, the free map ${free.maxX} wide`);
        }
        clearDialFrame();
      }
    }
    expect(unnamed).toEqual([]);
  } finally {
    vi.unstubAllGlobals();
  }
});

describe("a selection's ends and name", () => {
  /** Settles a selection of `id` with the camera framed on the whole canvas, the frame told `free` is the map left clear. */
  const settle = (id: string, zoom: number, free = { minX: 0, minY: 0, maxX: W, maxY: H }) => {
    settleAt(cameraOn(id, {}), zoom, { focusedNodeId: id, freeRect: free });
  };
  const capabilities = [...model.capabilityById.keys()];
  type Plate = { minX: number; minY: number; maxX: number; maxY: number };
  const drawnTags = () => [...frameState.names.tags.values()].filter((tag) => tag.frame === frameState.frame && tag.share > 0);
  /** The free map beside an open detail panel, the concept list on its other side, its foot ending short of the canvas. */
  const BETWEEN = { minX: 300, minY: 148, maxX: 760, maxY: 744 };
  const PANELS = [{ minX: 0, minY: 24, maxX: 292, maxY: H }, { minX: 768, minY: 24, maxX: W, maxY: H }];
  /** A camera at the scale `BETWEEN` gives, with `id` at `x`, `y` on screen. */
  const cameraAt = (id: string, worldKey: object, x: number, y: number) => cameraOn(id, worldKey, { model, scene }, { minX: x - 230, maxX: x + 230, minY: y - 298, maxY: y + 298 });

  /**
   * Every place 2 px apart along its edge where the tag of `far` would stand clear of what the last frame
   * drew: `EDGE_AIR` from the corners and the other tags, 5 px from a lit name or disc.
   */
  const clearPlaces = (built: DialModel, far: string, edge: ExitTag["edge"], free: Plate): number[] => {
    const EDGE_AIR = 11;
    const solid: Plate[] = [];
    const add = (box: Plate, air: number) => solid.push({ minX: box.minX - air, minY: box.minY - air, maxX: box.maxX + air, maxY: box.maxY + air });
    const onMap = (p: Point | undefined) => p !== undefined && p.x >= free.minX && p.x <= free.maxX && p.y >= free.minY && p.y <= free.maxY;
    const marks = [...framePlan.discs, ...framePlan.domains, ...framePlan.dots].filter((d) => frameState.attention.named.has(d.id) && onMap(d));
    for (const d of marks) add({ minX: d.x - d.r, minY: d.y - d.r, maxX: d.x + d.r, maxY: d.y + d.r }, d.id === frameState.attention.focusId ? EDGE_AIR : 5);
    for (const { name, x, y, ink } of framePlan.names) {
      if (ink > 0.02 && marks.some((d) => d.id === name.id)) add({ minX: x - name.dx + name.box.minX, minY: y - name.dy + name.box.minY, maxX: x - name.dx + name.box.maxX, maxY: y - name.dy + name.box.maxY }, 5);
    }
    eachDrawnExitTag((minX, minY, maxX, maxY) => add({ minX, minY, maxX, maxY }, EDGE_AIR));
    const tag = { text: built.capabilityById.get(far)?.label ?? built.domainById.get(far)?.label ?? far } as ExitTag;
    setTagEdge(tag, edge);
    const side = edge === "left" || edge === "right";
    const plate = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
    const clear: number[] = [];
    for (let at = side ? free.minY : free.minX; at <= (side ? free.maxY : free.maxX); at += 2) {
      standTag(tag, at);
      plateOf(tag, plate);
      if (side ? plate.minY < free.minY + EDGE_AIR || plate.maxY > free.maxY - EDGE_AIR : plate.minX < free.minX + EDGE_AIR || plate.maxX > free.maxX - EDGE_AIR) continue;
      if (!solid.some((box) => plate.minX < box.maxX && plate.maxX > box.minX && plate.minY < box.maxY && plate.maxY > box.minY)) clear.push(at);
    }
    return clear;
  };

  it("names the ends under the panel past a long column of the selection's names", () => {
    const id = "capability:project-source-binding";
    settleAt(cameraAt(id, {}, 645, 595), 1.5, { focusedNodeId: id, freeRect: BETWEEN, nameObstacles: PANELS, elementLabel: (end) => frozenVault.nodes.find((node) => node.id === end)?.title ?? end });
    expect(drawnTags().map((tag) => tag.far)).toEqual(expect.arrayContaining(["element:graph-engine", "element:vault-file-store"]));
  });

  it("draws the line to an end in view past the foot of the free map all the while the selection reaches that foot and goes past it", () => {
    const id = "capability:agent-environment-doctor";
    const far = "element:acp-runtime-gate";
    const worldKey = {};
    const wrong: string[] = [];
    let was: Point | null = null;
    let now = 0;
    for (let y = 734; y <= 760; y += 1) {
      for (let i = 0; i < (y === 734 ? 60 : 1); i += 1, now += FRAME_MS) paintFlatGraphFrame(cameraAt(id, worldKey, 530, y)(1.5, { focusedNodeId: id, freeRect: BETWEEN, nameObstacles: PANELS, now }), TOKENS);
      const disc = [...framePlan.discs, ...framePlan.dots].find((d) => d.id === far)!;
      const { key, path } = framePlan.focusArcs.find((arc) => arc.key.includes(far))!;
      const [start, end] = key.endsWith(far) ? [path.a, path.b] : [path.b, path.a];
      expect(disc.y).toBeGreaterThan(BETWEEN.maxY);
      expect(disc.y).toBeLessThan(H);
      if (Math.hypot(end.x - start.x, end.y - start.y) < 4) wrong.push(`no line at y ${y}`);
      if (was !== null && Math.hypot(end.x - was.x, end.y - was.y) > 24) wrong.push(`its end jumps at y ${y}`);
      if (y === 760 && Math.hypot(end.x - disc.x, end.y - disc.y) > disc.r + 12) wrong.push("short of its disc");
      was = { x: end.x, y: end.y };
    }
    expect(wrong).toEqual([]);
  });

  /** A free map 300 px wide between its panels, its foot ending short of the canvas. */
  const SLIM = { minX: 300, minY: 148, maxX: 600, maxY: 744 };
  const SLIM_PANELS = [{ minX: 0, minY: 24, maxX: 292, maxY: H }, { minX: 608, minY: 24, maxX: W, maxY: H }];

  it("ends both lines of a pair that depends both ways at an edge with room for one of their tags", () => {
    const built = vaultModel(STOREFRONT_ONTOLOGY as unknown as typeof frozenVault);
    const world = { model: built, scene: placedScene(built) };
    let shared = 0;
    for (const [id, zoom, x, y] of [["domain:catalog", 2.2, 450, 660], ["domain:order", 1.5, 360, 690], ["domain:order", 2.2, 360, 690]] as const) {
      settleAt(cameraOn(id, {}, world, { minX: x - 150, maxX: x + 150, minY: y - 298, maxY: y + 298 }), zoom, { focusedNodeId: id, freeRect: SLIM, nameObstacles: SLIM_PANELS });
      const tags = [...frameState.names.tags].filter(([, tag]) => tag.frame === frameState.frame);
      for (const [key, tag] of tags) {
        if (tag.share > 0 || !tags.some(([, other]) => other.far === tag.far && other.share === 1)) continue;
        shared += 1;
        const { path } = framePlan.focusArcs.find((arc) => arc.key === key)!;
        expect(Math.max(path.a.y, path.b.y)).toBeLessThanOrEqual(SLIM.maxY + 1);
      }
    }
    expect(shared).toBeGreaterThan(2);
  });

  it("draws a line on to its end's disc and back over the fade, never at once, as its edge runs out of room in a pan", () => {
    const id = "capability:import-dependency-inference";
    const worldKey = {};
    const last = new Map<string, Point>();
    let most = 0;
    let now = 0;
    for (let i = 0; i <= 110; i += 1) {
      const y = 560 + (i <= 55 ? i : 110 - i) * 3;
      const camera = cameraOn(id, worldKey, { model, scene }, { minX: 300, maxX: 600, minY: y - 298, maxY: y + 298 });
      for (let k = 0; k < (i === 0 ? 60 : 1); k += 1, now += FRAME_MS) paintFlatGraphFrame(camera(1.5, { focusedNodeId: id, freeRect: SLIM, nameObstacles: SLIM_PANELS, now }), TOKENS);
      for (const { key, path } of framePlan.focusArcs) {
        const end = key.endsWith(`>${id}`) ? path.a : path.b;
        const was = last.get(key);
        if (was && i > 0) most = Math.max(most, Math.hypot(end.x - was.x, end.y - was.y));
        last.set(key, { x: end.x, y: end.y });
      }
    }
    expect(most).toBeGreaterThan(10);
    // The disc lies some 500 px on, seven frames' fade away: at once it is a step of over 150 px.
    expect(most).toBeLessThan(100);
  });

  it("names an end the panel cuts once: by its edge tag, its disc and name gone", () => {
    const twice: string[] = [];
    let cut = 0;
    for (const id of capabilities) {
      settle(id, 1.6);
      const lit = frameState.attention.lit;
      const self = framePlan.discs.find((d) => d.id === id);
      const end = framePlan.discs.find((d) => d.id !== id && lit?.has(d.id) === true && d.ink > 0.5 && self !== undefined && d.x > self.x + 40 && d.x < W);
      if (!end) continue;
      // A right panel whose edge runs half a pixel short of that end's centre.
      const free = { minX: 0, minY: 0, maxX: end.x - 0.5, maxY: H };
      settle(id, 1.6, free);
      const d = framePlan.discs.find((m) => m.id === end.id);
      if (!d || d.x < free.maxX) continue;
      cut += 1;
      if (d.ink > 0.01) twice.push(`${id} -> ${d.id} disc ${d.ink.toFixed(2)}`);
      if (framePlan.names.some((n) => n.name.id === d.id && n.ink > 0.01)) twice.push(`${id} -> ${d.id} name`);
      if (exitedShare(d.id) < 1) twice.push(`${id} -> ${d.id} no tag`);
    }
    expect(cut).toBeGreaterThan(2);
    expect(twice).toEqual([]);
  });

  it("takes an end's disc and name off the visible canvas only for a tag it draws, and runs its line to the disc it keeps", () => {
    // A free map 300 px wide whose foot ends short of the canvas, so an end below it still stands in view.
    const free = { minX: 300, minY: 148, maxX: 600, maxY: 744 };
    const at = { minX: 300, maxX: 600, minY: 386, maxY: 982 };
    const lost: string[] = [];
    let below = 0;
    let kept = 0;
    for (const id of capabilities) for (const zoom of [1.5, 2.5, 4]) {
      settleAt(cameraOn(id, {}, { model, scene }, at), zoom, { focusedNodeId: id, freeRect: free });
      const tagged = new Set([...frameState.names.tags.values()].filter((t) => t.frame === frameState.frame && t.share > 0).map((t) => t.far));
      const marks = [...framePlan.discs.map((d) => ({ id: d.id, x: d.x, y: d.y, r: d.r, ink: d.ink })), ...framePlan.dots.map((d) => ({ id: d.id, x: d.x, y: d.y, r: d.r, ink: d.alpha }))];
      for (const d of marks) {
        if (d.id === id || frameState.attention.lit?.has(d.id) !== true || d.x < free.minX || d.x > free.maxX || d.y < free.maxY || d.y > H) continue;
        below += 1;
        if (tagged.has(d.id)) continue;
        if (d.ink < 0.1) lost.push(`${id} at ${zoom}x -> ${d.id}`);
        for (const { key, path } of framePlan.focusArcs) {
          if (!key.endsWith(`:${id}>${d.id}`) && !key.endsWith(`:${d.id}>${id}`)) continue;
          kept += 1;
          if (Math.min(...[path.a, path.b].map((end) => Math.hypot(end.x - d.x, end.y - d.y))) > d.r + 12) lost.push(`${id} at ${zoom}x: no line to ${d.id}`);
        }
      }
    }
    expect(below).toBeGreaterThan(20);
    expect(kept).toBeGreaterThan(5);
    expect(lost).toEqual([]);
  });

  it.each([
    ["the storefront", () => vaultModel(STOREFRONT_ONTOLOGY as unknown as typeof frozenVault)],
    ["the frozen vault", () => model],
  ])("names each end once at rest, by its own name or its tag in full, with a tag wherever its edge has a clear place and none on a name or an end: %s", (_, read) => {
    const built = read();
    const world = { model: built, scene: placedScene(built) };
    // The app at 1410 x 840 with the concept list, the toolbar and the detail panel open; the list ends short of the free map's foot.
    const free = { minX: 388, minY: 84, maxX: 1050, maxY: 780 };
    const nameObstacles = [{ minX: 88, minY: 24, maxX: 388, maxY: 581 }, { minX: 412, minY: 24, maxX: 920, maxY: 60 }, { minX: 1058, minY: 30, maxX: W, maxY: 503 }];
    const stops = [[0, 0], [-160, 0], [-240, 0], [160, 0], [240, 0], [0, 0], [0, -160], [0, -260], [0, 160], [0, 260]] as const;
    const wrong: string[] = [];
    let tagged = 0;
    const ids = [...built.capabilityById.keys(), ...built.domainById.keys()].filter((_id, i) => i % 2 === 0);
    for (const id of ids) for (const zoom of [1.8, 2.8]) {
      const worldKey = {};
      let now = 0;
      for (const [dx, dy] of stops) {
        const camera = cameraOn(id, worldKey, world, { minX: free.minX + dx, maxX: free.maxX + dx, minY: free.minY + dy, maxY: free.maxY + dy });
        for (let i = 0, still = 0; still < 3; i += 1, now += UNREAD_FRAME_MS) {
          if (i > 400) throw new Error(`${id} never came to rest`);
          still = paintFlatGraphFrame(camera(zoom, { focusedNodeId: id, freeRect: free, nameObstacles, now }), TOKENS).branchMembersAnimating ? 0 : still + 1;
        }
        const at = `${id} ${zoom}x ${dx},${dy}`;
        const inkOf = new Map([...framePlan.discs, ...framePlan.domains].map((d) => [d.id, d.ink]));
        for (const d of framePlan.dots) inkOf.set(d.id, d.alpha);
        for (const tag of frameState.names.tags.values()) {
          if (tag.frame !== frameState.frame || tag.share === 0) continue;
          tagged += 1;
          if (exitedShare(tag.far) < 1) wrong.push(`${at}: faint tag ${tag.far}`);
          if ((inkOf.get(tag.far) ?? 0) > 0.02 || framePlan.names.some((n) => n.name.id === tag.far && n.ink > 0.02)) wrong.push(`${at}: twice ${tag.far}`);
        }
        for (const { key, path } of framePlan.focusArcs) {
          const far = key.slice(key.indexOf(":") + 1).split(">").find((end) => end !== id)!;
          const place = camera(zoom, {}).nodeScreen(far);
          const end = key.endsWith(`>${far}`) ? path.b : path.a;
          const long = Math.hypot(path.a.x - path.b.x, path.a.y - path.b.y) > 2;
          if (long && (inkOf.get(far) ?? 0) < 0.02 && (end.x < free.minX - 1 || end.x > free.maxX + 1 || end.y < 0 || end.y > free.maxY + 1)) wrong.push(`${at}: a line past the edge to nothing, ${key}`);
          if (place === null || (place.x >= free.minX && place.x <= free.maxX && place.y >= free.minY && place.y <= free.maxY) || drawnTags().some((tag) => tag.far === far)) continue;
          const tag = frameState.names.tags.get(key);
          if (tag === undefined || tag.frame !== frameState.frame) wrong.push(`${at}: no edge for ${far}`);
          else if (clearPlaces(built, far, tag.placeEdge, free).length > 0) wrong.push(`${at}: room for ${far} ${tag.placeEdge} at ${clearPlaces(built, far, tag.placeEdge, free)[0]}`);
        }
        eachDrawnExitTag((minX, minY, maxX, maxY) => {
          for (const d of [...framePlan.discs, ...framePlan.dots]) {
            if (frameState.attention.named.has(d.id) && (inkOf.get(d.id) ?? 0) > 0.02 && d.x >= free.minX && d.x <= free.maxX && d.y >= free.minY && d.y <= free.maxY
              && minX < d.x + d.r && maxX > d.x - d.r && minY < d.y + d.r && maxY > d.y - d.r) wrong.push(`${at}: over disc ${d.id}`);
          }
          for (const { name, x, y, ink } of framePlan.names) {
            const left = x - name.dx;
            const top = y - name.dy;
            if (ink > 0.02 && minX < left + name.box.maxX && maxX > left + name.box.minX && minY < top + name.box.maxY && maxY > top + name.box.minY) wrong.push(`${at}: over ${name.role} ${name.id}`);
          }
        });
      }
    }
    expect(tagged).toBeGreaterThan(200);
    expect(wrong).toEqual([]);
  });

  it("keeps every other capability clear of the edge the selection's name reads from", () => {
    const lead = 47.5;
    const crowded: string[] = [];
    for (const zoom of [1, 1.6]) for (const id of capabilities) {
      settle(id, zoom);
      const box = frameState.selectedNameBox;
      if (box === null) continue;
      const owner = model.capabilityOf.get(id);
      for (const d of framePlan.discs) {
        if (d.id === id || d.id === owner || d.y < box.minY || d.y > box.maxY || d.x >= box.minX) continue;
        if (box.minX - (d.x + d.r) < lead) crowded.push(`${zoom}x ${id}: ${d.id} ${(box.minX - d.x - d.r).toFixed(1)} px`);
      }
    }
    expect(crowded).toEqual([]);
  });
});

describe("the tag of an end off the free map, beside the selection's name", () => {
  type Plate = { minX: number; minY: number; maxX: number; maxY: number };
  const subject = "capability:subject";
  /** What the subject needs and is used by, each where it stands from the subject's disc, px: one under the panel, one above the map and two below it. */
  const ENDS = [
    { id: "capability:needed", label: "Partial Cancellation", x: 420, y: -60, needed: true },
    { id: "capability:above", label: "Price Lookup", x: 10, y: -600, needed: true },
    { id: "capability:user-a", label: "Payment Reconciliation", x: -30, y: 640, needed: false },
    { id: "capability:user-b", label: "Support Escalation", x: 25, y: 600, needed: false },
  ];
  const world = (() => {
    const nodes: MapConcept[] = [{ id: "project:p", label: "Project", kind: "project" }, { id: "domain:own", label: "Own", kind: "domain" }, { id: subject, label: "Refunds Settled Later", kind: "capability" }];
    const edges: MapRelation[] = [{ source: "project:p", target: "domain:own", relationType: "contains" }, { source: "domain:own", target: subject, relationType: "contains" }];
    for (const { id, label, needed } of ENDS) {
      nodes.push({ id, label, kind: "capability" });
      edges.push({ source: "domain:own", target: id, relationType: "contains" });
      edges.push({ source: needed ? subject : id, target: needed ? id : subject, relationType: "depends_on" });
    }
    const built = mapModelOf(nodes, edges);
    return { model: built, scene: placedScene(built) };
  })();
  /** The map an open panel leaves at the app's smallest window: about 300 px wide. */
  const NARROW = { minX: 500, minY: 100, maxX: 800, maxY: 400 };
  /** The toolbar along its top, which a name and a tag both keep under, and that panel. */
  const CHROME = [{ minX: NARROW.minX, minY: 0, maxX: NARROW.maxX, maxY: NARROW.minY }, { minX: NARROW.maxX + 8, minY: 0, maxX: W, maxY: H }];
  const LABELLED = { ...LABELS, reachNeeds: (n: number) => `Depends on ${n}`, reachNeededBy: (n: number) => `Used by ${n}` };
  /** The frame with the subject selected at `x`, `y` on screen, its ends standing off it as `ENDS` says. */
  const frameAt = (worldKey: object, x: number, y: number, now: number, freeRect = NARROW): DialFrameInput => {
    const camera = cameraOn(subject, worldKey, world)(1.6, { focusedNodeId: subject, freeRect, now, labels: LABELLED, nameObstacles: CHROME });
    const home = world.scene.graph!.positions;
    const own = home.get(subject)!;
    const nodeAt = (id: string) => {
      const end = ENDS.find((e) => e.id === id);
      return end ? { x: own.x + end.x / camera.scale, y: own.y + end.y / camera.scale } : home.get(id);
    };
    const toScreen = (wx: number, wy: number) => ({ x: x + (wx - own.x) * camera.scale, y: y + (wy - own.y) * camera.scale });
    return { ...camera, toScreen, nodeAt: nodeAt as DialFrameInput["nodeAt"], nodeScreen: (id) => { const p = nodeAt(id); return p ? toScreen(p.x, p.y) : null; } };
  };
  /** Paints until the map holds still; returns the time it did. */
  const settleAtPoint = (worldKey: object, x: number, y: number, from: number, freeRect = NARROW): number => {
    for (let i = 0, now = from; i < 240; i += 1, now += FRAME_MS) if (!paintFlatGraphFrame(frameAt(worldKey, x, y, now, freeRect), TOKENS).branchMembersAnimating && i > 30) return now;
    throw new Error("the map never came to rest");
  };
  const tagPlates = (): Plate[] => {
    const drawn: Plate[] = [];
    eachDrawnExitTag((minX, minY, maxX, maxY) => drawn.push({ minX, minY, maxX, maxY }));
    return drawn;
  };
  /** The selection's title and caption as the last frame drew them, a side they are leaving with them. */
  const nameBoxes = (): Plate[] => framePlan.names.filter((n) => n.name.id === subject && n.ink > 0.02).map((n) => {
    const { box, dx, dy } = n.name;
    return { minX: n.x - dx + box.minX, minY: n.y - dy + box.minY, maxX: n.x - dx + box.maxX, maxY: n.y - dy + box.maxY };
  });
  const meets = (a: Plate, b: Plate) => Math.min(a.maxX, b.maxX) > Math.max(a.minX, b.minX) && Math.min(a.maxY, b.maxY) > Math.max(a.minY, b.minY);
  const overName = () => tagPlates().some((tag) => nameBoxes().some((box) => meets(tag, box)));

  /** Whether a lit line ends on `tag`, or the few px of air short of it a line keeps. */
  const lineEndsOn = (tag: Plate) => framePlan.focusArcs.some(({ path }) => [path.a, path.b].some((end) => end.x > tag.minX - 4 && end.x < tag.maxX + 4 && end.y > tag.minY - 4 && end.y < tag.maxY + 4));

  it("stands off the title and its caption, off the other tags and inside the free map wherever the selection rests, its line still ending on it", () => {
    const wrong: string[] = [];
    let named = 0;
    for (let x = 560; x <= 740; x += 20) for (let y = 180; y <= 380; y += 20) {
      settleAtPoint({}, x, y, 0);
      const tags = tagPlates();
      named += tags.length;
      if (overName()) wrong.push(`over the name at ${x},${y}`);
      if (!tags.every(lineEndsOn)) wrong.push(`no line at ${x},${y}`);
      if (tags.some((tag, i) => tags.slice(i + 1).some((other) => meets(tag, other)))) wrong.push(`two tags at ${x},${y}`);
      if (tags.some((tag) => tag.minX < NARROW.minX || tag.minY < NARROW.minY || tag.maxX > NARROW.maxX || tag.maxY > NARROW.maxY)) wrong.push(`outside at ${x},${y}`);
    }
    expect(named).toBeGreaterThan(250);
    expect(wrong).toEqual([]);
  });

  it("is not drawn where the name leaves its edge no clear place, and comes back once it does", () => {
    const worldKey = {};
    const alongTop = () => tagPlates().filter((tag) => tag.minY < NARROW.minY + 20);
    const now = settleAtPoint(worldKey, 650, 175, 0);
    expect(nameBoxes().length).toBe(2);
    expect(alongTop()).toEqual([]);
    settleAtPoint(worldKey, 650, 300, now);
    expect(alongTop().length).toBe(1);
  });

  it("is drawn at rest wherever the name stands clear of its row, however near", () => {
    const missing: string[] = [];
    let near = 0;
    for (let y = 180; y <= 260; y += 4) {
      settleAtPoint({}, 650, y, 0);
      const top = Math.min(...nameBoxes().map((box) => box.minY));
      const row = NARROW.minY + 30;
      if (top < row || top > row + 40) continue;
      near += 1;
      if (!tagPlates().some((tag) => tag.minY < NARROW.minY + 20)) missing.push(`name ${(top - row).toFixed(0)} px under the row`);
    }
    expect(near).toBeGreaterThan(4);
    expect(missing).toEqual([]);
  });

  it("ends every line inside the free map or on its tag, the selection right beside an edge too", () => {
    const past: string[] = [];
    // A line starts on the selection's own ring, which an edge this near may cut.
    const ring = 20;
    for (const [x, y] of [[650, 104], [650, 110], [650, 122], [650, 396], [650, 388], [796, 250], [788, 250], [504, 250]] as const) {
      settleAtPoint({}, x, y, 0);
      for (const { key, path } of framePlan.focusArcs) for (const end of [path.a, path.b]) {
        if (end.x >= NARROW.minX && end.x <= NARROW.maxX && end.y >= NARROW.minY && end.y <= NARROW.maxY) continue;
        if (Math.hypot(end.x - x, end.y - y) < ring) continue;
        past.push(`${key} to ${end.x.toFixed(0)},${end.y.toFixed(0)} from ${x},${y}`);
      }
    }
    expect(past).toEqual([]);
  });

  it("moves in a frame no further than the camera did and a tag's own pace, never over the name on the way and never gone at once", () => {
    const step = 3;
    // How far in each tag stood in the frame before: one on its way out takes the whole of a name's exit to go.
    const stood = new Map<string, number>();
    const mostGone = FRAME_MS / FLAT_MOTION.exitMs + 0.01;
    // A tag's own pace is 0.9 px per ms; every name here is another length, so a plate's width says whose it is.
    const most = step + 0.9 * FRAME_MS + 0.01;
    const worldKey = {};
    const legs = [[560, 300], [760, 300], [760, 130], [580, 130], [580, 380], [700, 380], [700, 150], [530, 150], [530, 330], [650, 330], [650, 120]] as const;
    let [x, y]: readonly [number, number] = legs[0];
    let now = settleAtPoint(worldKey, x, y, 0);
    const wrong: string[] = [];
    let compared = 0;
    for (const [toX, toY] of legs.slice(1)) {
      while (x !== toX || y !== toY) {
        x += Math.max(-step, Math.min(step, toX - x));
        y += Math.max(-step, Math.min(step, toY - y));
        const before = tagPlates();
        paintFlatGraphFrame(frameAt(worldKey, x, y, (now += FRAME_MS)), TOKENS);
        if (overName()) wrong.push(`over the name at ${x},${y}`);
        for (const [key, tag] of frameState.names.tags) {
          const share = tag.frame === frameState.frame ? tag.share : 0;
          const gone = (stood.get(key) ?? 0) - share;
          if (gone > mostGone) wrong.push(`${tag.far} ${gone.toFixed(2)} gone at ${x},${y}`);
          stood.set(key, share);
        }
        for (const tag of tagPlates()) {
          const was = before.find((other) => Math.abs(other.maxX - other.minX - tag.maxX + tag.minX) < 0.01);
          if (!was) continue;
          compared += 1;
          const moved = Math.hypot(tag.minX - was.minX, tag.minY - was.minY);
          if (moved > most) wrong.push(`${moved.toFixed(0)} px at ${x},${y}`);
        }
      }
      now = settleAtPoint(worldKey, x, y, now);
      stood.clear();
    }
    expect(compared).toBeGreaterThan(600);
    expect(wrong).toEqual([]);
  });

  it("comes to rest where an edge has room for one tag of two", () => {
    for (let width = 200; width <= 280; width += 20) {
      const worldKey = {};
      const free = { ...NARROW, minX: NARROW.maxX - width };
      let now = 0;
      for (let x = free.minX + 40; x <= free.maxX - 40; x += 14) paintFlatGraphFrame(frameAt(worldKey, x, 330, (now += FRAME_MS), free), TOKENS);
      now = settleAtPoint(worldKey, free.maxX - 40, 330, now, free);
      for (let i = 0; i < STILL_FRAMES; i += 1) expect(paintFlatGraphFrame(frameAt(worldKey, free.maxX - 40, 330, (now += FRAME_MS), free), TOKENS).branchMembersAnimating).toBe(false);
    }
  });
});
