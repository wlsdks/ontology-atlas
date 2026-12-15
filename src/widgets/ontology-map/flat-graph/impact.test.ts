import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { decodeFlatLayoutReply, encodeFlatLayoutRequest } from "@/shared/lib/open-vault/flat-layout-wire";

import { askLayoutProgramSync } from "../../../../scripts/design/look/layout-program.mjs";
import { buildDialModel } from "../dial/dial-model";
import { circularDomainOrder } from "../dial/order";
import { dialFrameSummary, describeLastDialFrame } from "../dial/frame/frame";
import type { DialFrameInput, DialLabels, Point } from "../dial/dial-shapes";
import {
  directRelations, readContainmentTree, rollDirectedDomainFlows, rollDomainDependencies, rollRelatesCapabilityPairs, rollRelatesDomainPairs,
  type TreeInputEdge, type TreeInputNode,
} from "../model/containment-tree";
import { neuralImpactOfMapEdges } from "../model/dome-view/neural/neural-impact";
import type { OntologyMapTokens } from "../tokens/read-map-tokens";
import { attentionWithImpact, cachedGraphAttention, impactWalkedRelations, FLAT_LINE_BITS, inkUnder, resolveGraphAttention, type GraphAttention } from "./attention";
import { paintFlatGraphFrame } from "./frame";
import { FLAT_MOTION, GraphMotion, waveDelays } from "./motion";
import { fromFlatLayoutReply, toFlatLayoutRequest } from "./flat-layout-request";
import { flatGraphScene } from "./scene";
import { resolveFlatGraphTokens } from "./tokens";

function readCssValues(): Map<string, string> {
  const values = new Map<string, string>();
  for (const file of ["app/styles/map-graph-tokens.css", "app/styles/tokens.css", "app/styles/base-map-tokens.css"]) {
    const css = readFileSync(join(process.cwd(), file), "utf8");
    for (const m of css.matchAll(/(--[\w-]+):\s*([^;]+);/g)) if (!values.has(m[1]!)) values.set(m[1]!, m[2]!.trim());
  }
  return values;
}

const CSS_VALUES = readCssValues();
const TOKENS = resolveFlatGraphTokens((v) => CSS_VALUES.get(v) ?? "");
const P = TOKENS.paint;
const LABELS: DialLabels = {
  units: (c, e) => `${c} capabilities · ${e} elements`, stale: (n) => `${n} stale`, orphans: (n) => `${n} unplaced`, more: (n) => `+${n}`,
  ring: () => "", reading: () => "", settling: () => "", linksShown: () => "",
};

/**
 * Two domains; in the first a chain of capabilities each depending on the one before (`c1` on `c0`,
 * ..., `c4` on `c3`), and an element of `c4` that depends on `c4`. Selecting `c0` reaches `c1` directly,
 * then `c2`, `c3`, `c4` and the element at distances 2 to 5.
 */
const NODES: TreeInputNode[] = [
  { id: "p", label: "Project", kind: "project" },
  { id: "d0", label: "Chain", kind: "domain" },
  { id: "d1", label: "Other", kind: "domain" },
  ...[0, 1, 2, 3, 4].map((i): TreeInputNode => ({ id: `c${i}`, label: `Step ${i}`, kind: "capability" })),
  { id: "o0", label: "Other step", kind: "capability" },
  { id: "e4", label: "Step four part", kind: "element" },
];
const EDGES: TreeInputEdge[] = [
  { source: "p", target: "d0", kind: "contains", relationType: "contains" },
  { source: "p", target: "d1", kind: "contains", relationType: "contains" },
  ...[0, 1, 2, 3, 4].map((i): TreeInputEdge => ({ source: "d0", target: `c${i}`, kind: "contains", relationType: "contains" })),
  { source: "d1", target: "o0", kind: "contains", relationType: "contains" },
  { source: "c4", target: "e4", kind: "contains", relationType: "contains" },
  ...[1, 2, 3, 4].map((i): TreeInputEdge => ({ source: `c${i}`, target: `c${i - 1}`, kind: "depends", relationType: "depends_on" })),
  { source: "e4", target: "c4", kind: "depends", relationType: "depends_on" },
];
const tree = readContainmentTree(NODES, EDGES);
const dependencies = rollDomainDependencies(tree, EDGES);
const model = buildDialModel({
  tree, dependencies, flows: rollDirectedDomainFlows(dependencies, rollRelatesDomainPairs(tree, EDGES)),
  elementIds: ["e4"], relates: rollRelatesCapabilityPairs(tree, EDGES), direct: directRelations(EDGES),
});
const MAP_EDGES = EDGES.map((e) => ({ source: e.source, target: e.target, kind: e.kind as "contains" | "depends", relationType: e.relationType }));
const impactOf = (id: string) => neuralImpactOfMapEdges(MAP_EDGES, id);
/** The relations the impact walks, read from the edges as the frame reads the world's. */
const walkedOf = (edges: readonly TreeInputEdge[]) => impactWalkedRelations(edges.map((e) => ({ sourceId: e.source, targetId: e.target, kind: e.kind as "contains" | "depends", relationType: e.relationType })));
const WALKED = walkedOf(EDGES);
const selected = (id: string) => resolveGraphAttention(model, id, true);

describe("a selection's impact in Flat", () => {
  it("lifts every dependant at distance 2 or more at a strength that falls with distance, and draws each outward hop past its own lines", () => {
    const impact = impactOf("c0");
    expect(impact.countAt).toEqual([1, 1, 1, 1, 1]);
    const base = selected("c0");
    const a = attentionWithImpact(model, base, impact, P, WALKED);
    expect([...a.lifted].map(([id, l]) => [id, l.distance])).toEqual([["c2", 2], ["c3", 3], ["c4", 4], ["e4", 5]]);
    expect(a.lifted.get("c2")!.strength).toBe(P.impactNear);
    expect(a.lifted.get("c3")!.strength).toBe(P.impactMid);
    expect(a.lifted.get("e4")!.strength).toBe(P.impactFar);
    expect(P.impactNear).toBeGreaterThan(P.impactMid);
    expect(P.impactMid).toBeGreaterThan(P.impactFar);
    const indirect = a.lines.filter((l) => l.lift !== undefined);
    expect(indirect.map((l) => [l.key, l.kind, l.lift])).toEqual([
      ["indirect:c2>c1", "neededBy", P.impactNear],
      ["indirect:c3>c2", "neededBy", P.impactMid],
      ["indirect:c4>c3", "neededBy", P.impactFar],
      ["indirect:e4>c4", "neededBy", P.impactFar],
    ]);
    expect(a.impact).toEqual({ focusId: "c0", countAt: [1, 1, 1, 1, 1] });
  });

  it("keeps the selection's own lit set, lines, reach and names, so the camera frames what it framed before", () => {
    const base = cachedGraphAttention(model, "c0", true);
    const a = attentionWithImpact(model, base, impactOf("c0"), P, WALKED);
    expect(a.lit).toBe(base.lit);
    expect(a.named).toBe(base.named);
    expect(a.reach).toEqual(base.reach);
    expect(a.lines.slice(0, base.lines.length)).toEqual(base.lines);
    expect(a.key).not.toBe(base.key);
  });

  it("keeps one key for a rebuilt impact that lights the same concepts, so it does not replay", () => {
    const base = selected("c0");
    expect(attentionWithImpact(model, base, impactOf("c0"), P, WALKED).key).toBe(attentionWithImpact(model, base, impactOf("c0"), P, WALKED).key);
  });

  it("sinks a lifted dependant less the nearer it lies, and leaves the lit set and the rest as they were", () => {
    const a = attentionWithImpact(model, selected("c0"), impactOf("c0"), P, WALKED);
    const sink = P.sinkInk;
    expect(inkUnder(a, "c1", sink)).toBe(1);
    expect(inkUnder(a, "o0", sink)).toBe(sink);
    const inks = ["c2", "c3", "c4"].map((id) => inkUnder(a, id, sink));
    expect(inks[0]).toBeLessThan(1);
    expect(inks[0]).toBeGreaterThan(inks[1]!);
    expect(inks[1]).toBeGreaterThan(inks[2]!);
    expect(inks[2]).toBeGreaterThan(sink);
  });

  it("changes nothing for a hover, a domain, the project, or an impact of another concept", () => {
    const hover = resolveGraphAttention(model, "c0", false);
    expect(attentionWithImpact(model, hover, impactOf("c0"), P, WALKED)).toBe(hover);
    for (const id of ["d0", "p"]) {
      const base = selected(id);
      expect(attentionWithImpact(model, base, impactOf(id), P, WALKED)).toBe(base);
    }
    const base = selected("c0");
    expect(attentionWithImpact(model, base, impactOf("c1"), P, WALKED)).toBe(base);
  });

  it("draws no hop for a directional relation other than depends_on between concepts at adjacent distances", () => {
    // `b` needs `a`; `x` and `y` need `b`; `z` needs `x` and implements `y`: `y` at 2, `z` at 3.
    const nodes: TreeInputNode[] = [
      { id: "p", label: "Project", kind: "project" },
      { id: "d", label: "Domain", kind: "domain" },
      ...["a", "b", "x", "y", "z"].map((id): TreeInputNode => ({ id, label: `Concept ${id}`, kind: "capability" })),
    ];
    const edges: TreeInputEdge[] = [
      { source: "p", target: "d", kind: "contains", relationType: "contains" },
      ...["a", "b", "x", "y", "z"].map((id): TreeInputEdge => ({ source: "d", target: id, kind: "contains", relationType: "contains" })),
      { source: "b", target: "a", kind: "depends", relationType: "depends_on" },
      { source: "x", target: "b", kind: "depends", relationType: "depends_on" },
      { source: "y", target: "b", kind: "depends", relationType: "depends_on" },
      { source: "z", target: "x", kind: "depends", relationType: "depends_on" },
      { source: "z", target: "y", kind: "depends", relationType: "implements" },
    ];
    const t = readContainmentTree(nodes, edges);
    const deps = rollDomainDependencies(t, edges);
    const m = buildDialModel({
      tree: t, dependencies: deps, flows: rollDirectedDomainFlows(deps, rollRelatesDomainPairs(t, edges)),
      elementIds: [], relates: rollRelatesCapabilityPairs(t, edges), direct: directRelations(edges),
    });
    expect(m.conceptRelations).toContainEqual({ from: "z", to: "y", kind: "depends" });
    const impact = neuralImpactOfMapEdges(edges.map((e) => ({ source: e.source, target: e.target, kind: e.kind as "contains" | "depends", relationType: e.relationType })), "a");
    expect(Object.fromEntries(impact.distance)).toEqual({ b: 1, x: 2, y: 2, z: 3 });
    const a = attentionWithImpact(m, resolveGraphAttention(m, "a", true), impact, P, walkedOf(edges));
    expect(a.lines.filter((l) => l.lift !== undefined).map((l) => l.key).sort()).toEqual(["indirect:x>b", "indirect:y>b", "indirect:z>x"]);
    expect(a.lifted.has("z")).toBe(true);
  });

  it("adds nothing when only the selection's own lines are reached", () => {
    const base = selected("c4");
    expect(impactOf("c4").countAt).toEqual([1]);
    expect(attentionWithImpact(model, base, impactOf("c4"), P, WALKED)).toBe(base);
  });
});

const W = 1200;
const H = 800;

/** The scene the map draws for the model, laid out by the app's Rust code (`site-data layout`). */
const SCENE = (() => {
  const { order } = circularDomainOrder(model, null);
  const request = toFlatLayoutRequest(model, order, TOKENS.layout, null, null, 1);
  const { bytes, ids } = encodeFlatLayoutRequest(request);
  return flatGraphScene(order, TOKENS.layout, fromFlatLayoutReply(decodeFlatLayoutReply(askLayoutProgramSync(bytes), ids), request));
})();

function frameInput(over: Partial<DialFrameInput>, worldKey: object): DialFrameInput {
  const scene = SCENE;
  const graph = scene.graph!;
  const e = graph.extent;
  const scale = Math.min(W / (e.maxX - e.minX), H / (e.maxY - e.minY));
  const toScreen = (x: number, y: number): Point => ({ x: W / 2 + (x - (e.minX + e.maxX) / 2) * scale, y: H / 2 + (y - (e.minY + e.maxY) / 2) * scale });
  const noop = () => undefined;
  const ctx = new Proxy({ measureText: (text: string) => ({ width: String(text).length * 6 }), canvas: { width: W, height: H } }, {
    get: (target, key) => (key in target ? target[key as keyof typeof target] : key === "createLinearGradient" || key === "createRadialGradient" ? () => ({ addColorStop: noop }) : key === "getLineDash" ? () => [] : key === "getTransform" ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) : noop),
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
  return {
    ctx, dial: { model, scene, overviewPadPx: { left: 0, right: 0, top: 0, bottom: 0 }, labels: LABELS }, worldKey,
    nodeScreen: (id) => { const p = graph.positions.get(id); return p ? toScreen(p.x, p.y) : null; }, toScreen, scale, zoomRatio: 1,
    viewportWidth: W, viewportHeight: H, freeRect: { minX: 0, minY: 0, maxX: W, maxY: H },
    mapTokens: { canvasBgNear: "#101014" } as unknown as OntologyMapTokens, dialTokens: {} as DialFrameInput["dialTokens"], labels: LABELS, evidence: null,
    hoveredNodeId: null, focusedNodeId: null, agentFocusNodeId: null, selectionPulse: null, appearOf: () => 1, hubCount: null,
    now: 0, reducedMotion: true, domainAppear: 1, elementLabel: (id) => id, impactWalked: WALKED,
    ...over,
  };
}

/** The strips and line kinds a frame drew once its motion landed under reduced motion. */
function landed(over: Partial<DialFrameInput>) {
  const world = {};
  paintFlatGraphFrame(frameInput({ now: 0 }, world), TOKENS);
  const result = paintFlatGraphFrame(frameInput({ ...over, now: 1_000 }, world), TOKENS);
  const probe = describeLastDialFrame(W, H)!;
  return { result, probe, lineKinds: dialFrameSummary()!.lineKinds, indirect: probe.strips.filter((s) => s.flowKey.startsWith("indirect:")) };
}

describe("a Flat frame under a selection's impact", () => {
  it("draws the impact's hops in the reach ink, thinner the farther, and names them in the key", () => {
    const { result, probe, lineKinds, indirect } = landed({ focusedNodeId: "c0", selectionImpact: impactOf("c0") });
    expect(result.impact).toEqual({ focusId: "c0", countAt: [1, 1, 1, 1, 1] });
    expect(probe.impact).toEqual({ focusId: "c0", countAt: [1, 1, 1, 1, 1] });
    expect(lineKinds & FLAT_LINE_BITS.indirect).not.toBe(0);
    const widths = new Map(indirect.map((s) => [s.flowKey, s.widthPx]));
    expect(widths.get("indirect:c2>c1")).toBeGreaterThan(widths.get("indirect:c3>c2")!);
    expect(widths.get("indirect:c3>c2")).toBeGreaterThan(widths.get("indirect:c4>c3")!);
    expect(new Set(indirect.map((s) => s.ink))).toEqual(new Set([TOKENS.inks.reach]));
  });

  it("lights no impact for the agent's focus with no selection", () => {
    const { result, probe, lineKinds, indirect } = landed({ agentFocusNodeId: "c0", selectionImpact: impactOf("c0") });
    expect(result.impact ?? null).toBeNull();
    expect(probe.impact).toBeNull();
    expect(indirect).toEqual([]);
    expect(lineKinds & FLAT_LINE_BITS.indirect).toBe(0);
  });

  it("lights no impact for a hover, even one the impact was read for", () => {
    const { result, indirect, lineKinds } = landed({ hoveredNodeId: "c0", selectionImpact: impactOf("c0") });
    expect(result.impact ?? null).toBeNull();
    expect(indirect).toEqual([]);
    expect(lineKinds & FLAT_LINE_BITS.indirect).toBe(0);
  });

  it("keeps a selection's impact while the pointer hovers another concept", () => {
    const { result, indirect } = landed({ focusedNodeId: "c0", hoveredNodeId: "o0", selectionImpact: impactOf("c0") });
    expect(result.impact?.focusId).toBe("c0");
    expect(indirect.length).toBeGreaterThan(0);
  });

  it("lights no impact read for a concept other than the selection", () => {
    const { result, indirect } = landed({ focusedNodeId: "c0", selectionImpact: impactOf("c1") });
    expect(result.impact ?? null).toBeNull();
    expect(indirect).toEqual([]);
  });
});

describe("the impact's arrival", () => {
  const POSITIONS: Record<string, Point> = { c0: { x: 0, y: 0 }, c1: { x: 10, y: 0 }, c2: { x: 20, y: 0 }, c3: { x: 30, y: 0 }, c4: { x: 40, y: 0 }, e4: { x: 45, y: 0 }, d0: { x: 5, y: 5 }, o0: { x: 99, y: 0 } };
  const delaysOf = (a: GraphAttention) => waveDelays(a, (id) => POSITIONS[id], FLAT_MOTION.waveMs);
  const rest = resolveGraphAttention(model, null, false);
  const motionAtRest = () => {
    const motion = new GraphMotion(rest);
    motion.advance(rest, 0, false, delaysOf);
    for (const id of Object.keys(POSITIONS)) motion.see(id);
    return motion;
  };
  const SINK = P.sinkInk;
  const REST = P.restHue;

  it("arrives hop by hop after the selection's own wave", () => {
    const a = attentionWithImpact(model, cachedGraphAttention(model, "c0", true), impactOf("c0"), P, WALKED);
    const motion = motionAtRest();
    const startedAt: Record<string, number> = {};
    for (let now = 1_000; now <= 4_000; now += 8) {
      motion.advance(a, now, false, delaysOf);
      for (let i = 0; i < motion.drawnCount; i += 1) {
        const { line, reach } = motion.drawn[i]!;
        if (reach > 0 && startedAt[line.key] === undefined) startedAt[line.key] = now;
      }
    }
    expect(startedAt["neededBy:c1>c0"]!).toBeLessThan(startedAt["indirect:c2>c1"]!);
    expect(startedAt["indirect:c2>c1"]!).toBeLessThan(startedAt["indirect:c3>c2"]!);
    expect(startedAt["indirect:c3>c2"]!).toBeLessThan(startedAt["indirect:c4>c3"]!);
    const delays = delaysOf(a);
    expect(delays.get("c2")!).toBeGreaterThan(delays.get("c1")!);
    expect(delays.get("c3")!).toBeGreaterThan(delays.get("c2")!);
    expect(delays.get("c4")!).toBeGreaterThan(delays.get("c3")!);
    expect(motion.settled).toBe(true);
    expect(motion.endAt - 1_000, "the whole impact lands within 3 seconds").toBeLessThan(3_000);
    expect(motion.ink("c2", SINK, REST)).toBeCloseTo(SINK + (1 - SINK) * P.impactNear);
  });

  it("sinks a lifted dependant with the rest first, then lifts it as its hop arrives", () => {
    const a = attentionWithImpact(model, cachedGraphAttention(model, "c0", true), impactOf("c0"), P, WALKED);
    const motion = motionAtRest();
    const inks: number[] = [];
    for (let now = 1_000; now <= 4_000; now += 8) {
      motion.advance(a, now, false, delaysOf);
      inks.push(motion.ink("c3", SINK, REST));
    }
    const least = Math.min(...inks);
    const final = inks.at(-1)!;
    expect(least).toBeLessThan(SINK + 0.05);
    expect(final).toBeCloseTo(SINK + (1 - SINK) * P.impactMid);
    expect(inks.indexOf(least)).toBeLessThan(inks.findIndex((ink, i) => i > inks.indexOf(least) && ink > least + 0.1));
  });

  it("lands at once under reduced motion", () => {
    const a = attentionWithImpact(model, cachedGraphAttention(model, "c0", true), impactOf("c0"), P, WALKED);
    const motion = motionAtRest();
    motion.advance(a, 1_000, true, delaysOf);
    expect(motion.settled).toBe(true);
    expect(motion.ink("c4", SINK, REST)).toBeCloseTo(SINK + (1 - SINK) * P.impactFar);
  });

  it("joins an impact that arrives a frame after the selection to the running wave instead of starting again", () => {
    const base = cachedGraphAttention(model, "c0", true);
    const a = attentionWithImpact(model, base, impactOf("c0"), P, WALKED);
    const motion = motionAtRest();
    motion.advance(base, 1_000, false, delaysOf);
    motion.advance(base, 1_016, false, delaysOf);
    const startAt = motion.startAt;
    motion.advance(a, 1_032, false, delaysOf);
    expect(motion.startAt).toBe(startAt);
    expect(motion.current).toBe(a);
    let last = 0;
    for (let now = 1_040; now <= 3_000; now += 8) {
      motion.advance(a, now, false, delaysOf);
      const ink = motion.ink("c1", SINK, REST);
      expect(ink).toBeGreaterThanOrEqual(last - 1e-9);
      last = ink;
    }
    expect(motion.ink("c3", SINK, REST)).toBeCloseTo(SINK + (1 - SINK) * P.impactMid);
  });
});
