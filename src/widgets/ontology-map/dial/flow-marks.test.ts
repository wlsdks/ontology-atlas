import type { MapConcept, MapRelation } from "@/shared/lib/open-vault/view-layout/map-graph";
import { mapModelOf } from "../../../../tests/helpers/map-model";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { OntologyMapTokens } from "../tokens/read-map-tokens";
import { resolveDialAttention } from "./dial-model";
import { buildFlowMarks, type FlowMarksInput } from "./flow-marks";
import { fanAngles } from "./flow/stubs";
import { crossfadeInk, mixOver, resolveDialInks } from "./ink";
import { countCrossings, namesCrossed, sampleStrips } from "./frame/frame";
import { resolveDialTokens } from "./tokens";
import type { Box, DialAttention, DialCluster, DialItem, DialMarks, DialModel, DialScene, Point } from "./dial-shapes";

const css = readFileSync("app/styles/map-dial-tokens.css", "utf8");
const TOKENS = resolveDialTokens((v) => (v === "--map-panel-text-primary" ? "#f4f4f8" : css.match(new RegExp(`${v}:\\s*([^;]+);`))?.[1] ?? ""));

const MAP = {
  canvasBgNear: "#101014", edgeDepends: "#8a8fa8", indigoBright: "#8b8cff", edgeSelected: "rgba(120, 130, 255, 0.8)", labelDomain: "#d0d2dc",
  labelElement: "#9a9caa", labelCapability: "#b8bac8", labelProject: "#e8e8f0", edgeContainsL2: "#3a3c48", nodeFillCapability: "#20222c",
  nodeStrokeCapability: "#7a7e96", nodeFillElement: "#1a1c24", nodeStrokeElement: "#6a6e80", nodeHoleFill: "#0c0c10", statusWarning: "#e0a040",
  nodeStrokeDim: "#44465a", egoRestAlpha: 0.32,
} as unknown as OntologyMapTokens;

const DOMAINS = 9;
const RING = 300;
const CAP_OFFSET = 40;

function modelOf(deps: [string, string][], relates: [string, string][] = []): DialModel {
  const nodes: MapConcept[] = [{ id: "p", label: "P", kind: "project" }];
  const edges: MapRelation[] = [];
  for (let d = 0; d < DOMAINS; d += 1) {
    nodes.push({ id: `d${d}`, label: `Domain ${d}`, kind: "domain" });
    edges.push({ source: "p", target: `d${d}`, relationType: "contains" });
    for (let c = 0; c < 2; c += 1) {
      nodes.push({ id: `d${d}c${c}`, label: `Cap ${d}.${c}`, kind: "capability" });
      edges.push({ source: `d${d}`, target: `d${d}c${c}`, relationType: "contains" });
    }
  }
  for (const [s, t] of deps) edges.push({ source: s, target: t, relationType: "depends_on" });
  for (const [s, t] of relates) edges.push({ source: s, target: t, relationType: "related_to" });
  return mapModelOf(nodes, edges);
}

function sceneOf(model: DialModel): DialScene {
  const positions = new Map<string, Point>([["p", { x: 0, y: 0 }]]);
  const clusters: DialCluster[] = model.domains.map((d, i) => {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / DOMAINS;
    const chip = { x: Math.cos(angle) * RING, y: Math.sin(angle) * RING };
    positions.set(d.id, chip);
    const items: DialItem[] = d.capabilityIds.map((id, k) => {
      const a = angle + (k === 0 ? 1 : -1) * 1.2;
      const p = { x: chip.x + Math.cos(a) * CAP_OFFSET, y: chip.y + Math.sin(a) * CAP_OFFSET };
      positions.set(id, p);
      return { id, direct: false, x: p.x, y: p.y, elementIds: [], elementPitch: 8 };
    });
    return { domainId: d.id, step: i < 3 ? 1 : 0, angle, chip, footprint: 50, items };
  });
  const itemById = new Map<string, DialItem>();
  for (const c of clusters) for (const it of c.items) itemById.set(it.id, it);
  return {
    branches: true,
    order: model.domains.map((d) => d.id),
    clusters, clusterByDomain: new Map(clusters.map((c) => [c.domainId, c])), itemById,
    orphans: { ids: [], centre: { x: 0, y: 0 }, pitch: 1, radius: 0 }, extent: { minX: -RING, minY: -RING, maxX: RING, maxY: RING },
    positions, medianElementPitch: 8, memory: { order: [], radiusByStep: new Map(), angleById: new Map(), itemOrder: new Map() },
  };
}

const WIDE: Box = { minX: 0, minY: 0, maxX: 1000, maxY: 800 };

function marks(): DialMarks {
  return { inks: [], strips: [], discs: [], squares: [], glyphs: [], texts: [], numerals: [], leaders: [] };
}

function run(model: DialModel, over: Partial<FlowMarksInput> & { focusId?: string } = {}) {
  const scene = sceneOf(model);
  const scale = over.scale ?? 0.5;
  const toScreen = (x: number, y: number) => ({ x: x + 500, y: y + 400 });
  const input: FlowMarksInput = {
    model, scene, tokens: TOKENS, inks: resolveDialInks(MAP, TOKENS), attention: resolveDialAttention(model, null, over.focusId ?? null), inkAttention: resolveDialAttention(model, null, over.focusId ?? null), previous: null,
    inkMix: 1, chordPresence: 1, scale, viewportWidth: 1000, viewportHeight: 800, freeRect: WIDE,
    nodeScreen: (id) => { const p = scene.positions.get(id); return p ? toScreen(p.x, p.y) : null; }, toScreen,
    endRadiusPx: (id) => (model.domainById.has(id) ? 12 : 4), appearOf: () => 1,
    measureText: (text) => text.length * 6, occupied: [], chords: [], resolution: { entered: null, resolved: false, endpointSlide: 0 },
    ...over,
  };
  const out = marks();
  const result = buildFlowMarks(input, out);
  return { out, input, result };
}

const near = (p: Point, q: Point, d: number) => Math.hypot(p.x - q.x, p.y - q.y) < d;
const overlap = (a: Box, b: Box) => a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY;

const BASE: [string, string][] = [
  ["d0c0", "d2c0"], ["d0c1", "d2c0"], ["d2c1", "d0c0"], ["d0", "d2"],
  ["d1c0", "d4c0"], ["d1c0", "d4c1"], ["d1c1", "d4c0"],
  ["d3c0", "d7c0"], ["d5c0", "d8c0"], ["d5c1", "d8c0"], ["d6c0", "d1c1"], ["d6c1", "d1c0"],
];

describe("buildFlowMarks", () => {
  it("keeps Flat branch direction readable at both overview and focus zoom", () => {
    const model = modelOf([["d0c0", "d2c0"]]);
    for (const scale of [0.24, 2.6]) {
      const scene = sceneOf(model);
      const { out } = run(model, { scene, scale });
      expect(out.strips.length).toBeGreaterThan(0);
      expect(out.strips.every(strip => strip.headEnd && strip.headSize >= 8)).toBe(true);
    }
  });

  it("labels only attended Flat bundles with the localized connection count", () => {
    const model = modelOf([["d0c0", "d3c0"], ["d0c1", "d3c0"], ["d3c1", "d0c0"]]);
    const scene = sceneOf(model);
    const connectionCount = (count: number) => `connections:${count}`;
    expect(run(model, { scene, connectionCount }).out.numerals).toHaveLength(0);
    const { out, result } = run(model, { scene, connectionCount, focusId: "d3" });
    expect(out.numerals.map(mark => mark.text)).toEqual([connectionCount(2)]);
    expect(result.links.map(link => [link.uv, link.vu])).toEqual([[2, 1]]);
    expect(out.strips).toHaveLength(2);
    expect(run(model, { scene, focusId: "d3" }).out.numerals).toHaveLength(0);
  });

  it("omits a localized count that cannot fit the free canvas while preserving its directed bundle", () => {
    const model = modelOf([["d0c0", "d1c0"], ["d0c1", "d1c0"]]);
    const scene = sceneOf(model);
    const points = new Map([["d0", { x: 500, y: 200 }], ["d1", { x: 500, y: 500 }]]);
    const options = { scene, focusId: "d0", nodeScreen: (id: string) => points.get(id) ?? null, connectionCount: (count: number) => `${count} connections` };
    const fitting = run(model, options);
    expect(fitting.out.numerals).toHaveLength(1);
    const freeRect = { minX: 480, minY: 100, maxX: 1000, maxY: 700 };
    const constrained = run(model, { ...options, freeRect });
    expect(constrained.out.numerals).toHaveLength(0);
    expect(constrained.out.strips).toHaveLength(1);
    expect(constrained.out.strips[0]).toMatchObject({ headEnd: true, gapT0: 0, gapT1: 0 });
    expect(constrained.result.links).toEqual(fitting.result.links);
  });

  it("recovers a blocked attended local route as a named directed stub without claiming an empty route", () => {
    const model = modelOf([["d0c0", "d1c0"]]);
    const scene = sceneOf(model);
    const points = new Map([["d0", { x: 500, y: 250 }], ["d1", { x: 500, y: 650 }]]);
    const blocker = { minX: 100, minY: 350, maxX: 900, maxY: 550 };
    const options = { scene, nodeScreen: (id: string) => points.get(id) ?? null, avoidTexts: [blocker], occupied: [blocker] };
    const attended = run(model, { ...options, focusId: "d0" });
    expect(attended.result.drawn).toEqual(["d0\0d1"]);
    expect(attended.result.stubs).toHaveLength(1);
    expect(attended.result.stubs[0]!.text).toBe("Domain 1 →1");
    expect(attended.out.strips).toHaveLength(1);
    expect(attended.out.strips[0]).toMatchObject({ role: "stub", headEnd: true });
    expect(attended.result.links[0]).toMatchObject({ uv: 1, vu: 0, total: 1 });
    const resting = run(model, options);
    expect(resting.result.links).toHaveLength(1);
    expect(resting.result.drawn).toEqual([]);
    expect(resting.out.strips).toEqual([]);
    const absent = run(model, { ...options, focusId: "d0", appearOf: () => 0 });
    expect(absent.result.links).toHaveLength(1);
    expect(absent.result.drawn).toEqual([]);
    expect(absent.result.stubs).toEqual([]);
    expect(absent.out.strips).toEqual([]);
  });

  it("keeps captions clear across near and reverse stub recovery", () => {
    const model = modelOf(Array.from({ length: 8 }, (_, i) => ["d0c0", `d${i + 1}c0`]));
    const scene = sceneOf(model);
    const points = new Map<string, Point>([["d0",{"x":494.8078582296148,"y":378.0255474965088}],["d1",{"x":409.6912756562233,"y":289.319518788252}],["d2",{"x":595.9670092677698,"y":473.7223935103975}],["d3",{"x":537.6757470425218,"y":570.3805720550008}],["d4",{"x":658.508271467872,"y":411.8390043708496}],["d5",{"x":503.2972159795463,"y":598.8866756507196}],["d6",{"x":453.97155943792313,"y":500.32259372761473}],["d7",{"x":536.1200988758355,"y":441.942815289367}],["d8",{"x":661.1285001272336,"y":507.7892823959701}]]);
    const blockers = [{"minX":463.6837573722005,"maxX":574.8334833607078,"minY":248.3083462761715,"maxY":334.30250503122807},{"minX":457.4129941407591,"maxX":483.95634279586375,"minY":437.7069683233276,"maxY":532.2491053119302},{"minX":427.8936962597072,"maxX":507.34679659828544,"minY":306.5404188307002,"maxY":404.95087295770645}];
    const painted = run(model, { scene, freeRect: { minX: 300, maxX: 750, minY: 200, maxY: 650 }, focusId: "d0", nodeScreen: id => points.get(id) ?? null, avoidTexts: blockers, occupied: [...blockers] });
    expect(painted.out.texts.some(text => text.id === "d0")).toBe(true);
    expect(painted.result.stubs.length).toBeGreaterThanOrEqual(2);
    expect(namesCrossed(sampleStrips(painted.out.strips), painted.out.texts)).toEqual({ count: 0, names: [] });
    expect(painted.result.links).toHaveLength(8);
    for (const key of painted.result.drawn) expect(painted.out.strips.some(strip => strip.flowKey === key)).toBe(true);
  });

  it("folds a capability without a drawn name into its domain", () => {
    const model = modelOf([["d0c0", "d3c0"], ["d0c1", "d3c0"]]);
    const resolution = { entered: "d0", resolved: true, endpointSlide: 1 };
    const keys = (named: ReadonlySet<string> | undefined) => run(model, { focusId: "d3", resolution, named }).result.links.map((l) => l.key).sort();
    expect(keys(undefined)).toEqual(["d0c0\0d3", "d0c1\0d3"]);
    expect(keys(new Set(["d0c0"]))).toEqual(["d0\0d3", "d0c0\0d3"]);
    expect(keys(new Set())).toEqual(["d0\0d3"]);
  });

  it("leaves 0 overlapping numeral boxes in every focus state", () => {
    const model = modelOf(BASE);
    const states = [null, ...model.domains.map((d) => d.id), ...[...model.capabilityById.keys()]];
    let drawn = 0;
    for (const focusId of states) {
      const { out } = run(model, { focusId: focusId ?? undefined, connectionCount: (count) => `${count} connections` });
      drawn += out.numerals.length;
      for (let i = 0; i < out.numerals.length; i += 1) {
        for (let j = i + 1; j < out.numerals.length; j += 1) expect(overlap(out.numerals[i]!.box, out.numerals[j]!.box)).toBe(false);
      }
    }
    expect(drawn).toBeGreaterThan(0);
  });

  it("draws relates-only dashed with no numeral, hidden while another domain is attended", () => {
    const model = modelOf([], [["d0", "d4"]]);
    const { out } = run(model);
    expect(out.strips).toHaveLength(1);
    expect(out.strips[0]).toMatchObject({ role: "relates", dashed: true });
    expect(out.numerals).toHaveLength(0);
    expect(run(model, { focusId: "d2" }).out.strips).toHaveLength(0);
    expect(run(model, { focusId: "d0" }).out.strips).toHaveLength(1);
  });

  it("draws no stroke when both ends leave the free rect", () => {
    const model = modelOf([["d0c0", "d4c0"]]);
    const free = { minX: 480, minY: 380, maxX: 520, maxY: 420 };
    const { out, result } = run(model, { freeRect: free });
    expect(out.strips).toHaveLength(0);
    expect(result.stubs).toHaveLength(0);
  });

  it("turns a link with one end outside the free rect into a stub whose text equals the counts", () => {
    const model = modelOf([["d0c0", "d1c0"], ["d0c1", "d1c0"], ["d1c1", "d0c0"], ["d0c0", "d5c0"], ["d4c0", "d0c0"]]);
    const chip = { x: 500, y: 100 };
    const free = { minX: chip.x - 150, minY: 20, maxX: chip.x + 150, maxY: 300 };
    const { out, result } = run(model, { freeRect: free, viewportWidth: 4000, viewportHeight: 4000 });
    const expected = new Set(["Domain 1 →2 ←1", "Domain 4 ←1", "Domain 5 →1"]);
    const texts = result.stubs.map((s) => s.text);
    expect(texts.length).toBeGreaterThanOrEqual(2);
    for (const t of texts) expect(expected.has(t)).toBe(true);
    expect(texts).toContain("Domain 1 →2 ←1");
    expect(new Set(out.strips.map((s) => s.flowKey))).toEqual(new Set(result.stubs.map((s) => s.flowKey)));
    expect(out.strips.every((s) => s.role === "stub")).toBe(true);
    for (const s of result.stubs) expect(s.box.minX >= free.minX && s.box.maxX <= free.maxX).toBe(true);
  });

  it("gives every attended stub stroke a light chord running in its own direction", () => {
    const model = modelOf([["d0c0", "d1c0"], ["d0c1", "d1c0"], ["d1c1", "d0c0"]]);
    const chip = { x: 500, y: 100 };
    const free = { minX: chip.x - 150, minY: 20, maxX: chip.x + 150, maxY: 300 };
    const { out, input } = run(model, { freeRect: free, viewportWidth: 4000, viewportHeight: 4000, focusId: "d0" });
    const stubs = out.strips.filter((s) => s.role === "stub" && s.flowKey === "d0\0d1");
    expect(stubs).toHaveLength(2);
    expect(input.chords.map((c) => [c.sourceDomain, c.targetDomain]).sort()).toEqual([["d0", "d1"], ["d1", "d0"]]);
    const outward = input.chords.find((c) => c.sourceDomain === "d0")!;
    expect(Math.hypot(outward.a.x - chip.x, outward.a.y - chip.y)).toBeLessThan(Math.hypot(outward.b.x - chip.x, outward.b.y - chip.y));
  });

  it("leaves one stub per far end under a selection, carrying every count to it", () => {
    const model = modelOf([["d0c0", "d1c0"], ["d0c1", "d1c0"], ["d1c1", "d0c0"]]);
    const free = { minX: 350, minY: 20, maxX: 650, maxY: 300 };
    const resolution = { entered: "d0", resolved: true, endpointSlide: 1 };
    const named = new Set(["d0c0", "d0c1"]);
    const { result, out, input } = run(model, { freeRect: free, viewportWidth: 4000, viewportHeight: 4000, focusId: "d0", resolution, named, measureText: (text) => text.length * 3 });
    expect(result.links.map((l) => l.key).sort()).toEqual(["d0c0\0d1", "d0c1\0d1"]);
    expect(result.stubs.map((st) => st.text)).toEqual(["Domain 1 →2 ←1"]);
    const chip = input.nodeScreen("d0")!;
    const stubs = out.strips.filter((st) => st.role === "stub");
    expect(stubs).toHaveLength(2);
    const reach = 12 + 4 + TOKENS.flowSplitPx;
    for (const st of stubs) expect(Math.min(Math.hypot(st.ax - chip.x, st.ay - chip.y), Math.hypot(st.bx - chip.x, st.by - chip.y))).toBeLessThan(reach);
  });

  it("keeps a stub on its own near end when it is the only one to that far end", () => {
    const model = modelOf([["d0c0", "d1c0"]]);
    const free = { minX: 350, minY: 20, maxX: 650, maxY: 300 };
    const resolution = { entered: "d0", resolved: true, endpointSlide: 1 };
    const { result, out, input } = run(model, { freeRect: free, viewportWidth: 4000, viewportHeight: 4000, focusId: "d0", resolution, named: new Set(["d0c0", "d0c1"]), measureText: (text) => text.length * 3 });
    expect(result.stubs.map((st) => st.text)).toEqual(["Domain 1 →1"]);
    const cap = input.nodeScreen("d0c0")!;
    const [st] = out.strips.filter((s) => s.role === "stub");
    expect(Math.hypot(st!.ax - cap.x, st!.ay - cap.y)).toBeLessThan(4 + 4 + 1);
  });

  it("recovers a blocked attended stub without losing its directed counts or light geometry", () => {
    const model = modelOf([["d0c0", "d1c0"], ["d0c1", "d1c0"], ["d1c1", "d0c0"]]);
    const over = { freeRect: { minX: 350, minY: 20, maxX: 650, maxY: 300 }, viewportWidth: 4000, viewportHeight: 4000, focusId: "d0" };
    const first = run(model, over).result.stubs[0]!;
    expect(first).toBeDefined();
    const { result, out, input } = run(model, { ...over, occupied: [first.box] });
    expect(result.stubs).toHaveLength(1);
    expect(result.stubs[0]!.text).toBe("Domain 1 →2 ←1");
    expect(overlap(first.box, result.stubs[0]!.box)).toBe(false);
    expect(result.drawn).toEqual(["d0\0d1"]);
    const strips = out.strips.filter((strip) => strip.role === "stub");
    expect(strips).toHaveLength(2);
    expect(input.chords.map((chord) => [chord.sourceDomain, chord.targetDomain])).toEqual([["d0", "d1"], ["d1", "d0"]]);
    for (const [index, chord] of input.chords.entries()) {
      const strip = strips[index]!;
      expect([chord.a.x, chord.a.y, chord.c.x, chord.c.y, chord.b.x, chord.b.y]).toEqual([strip.ax, strip.ay, strip.cx, strip.cy, strip.bx, strip.by]);
    }
    expect(namesCrossed(sampleStrips(out.strips), out.texts)).toEqual({ count: 0, names: [] });
  });

  it("keeps recovered outgoing arrowheads beyond their full-card source and leaves room for each head", () => {
    const model = modelOf([["d0c0", "d1c0"], ["d0c1", "d2c0"]]);
    const origin = { x: 500, y: 150 };
    const positions = new Map([["d0", origin], ["d1", { x: 500, y: -850 }], ["d2", { x: 500, y: 1150 }]]);
    const { out } = run(model, { focusId: "d0", freeRect: { minX: 350, minY: 0, maxX: 650, maxY: 300 }, endRadiusPx: () => 32,
      nodeScreen: (id) => positions.get(id) ?? null, occupied: [{ minX: 396, minY: 118, maxX: 604, maxY: 182 }, { minX: 499, minY: 207, maxX: 501, maxY: 208 }],
    });
    const strips = out.strips.filter((strip) => strip.role === "stub");
    expect(strips).toHaveLength(2);
    for (const strip of strips) {
      const start = Math.hypot(strip.ax - origin.x, strip.ay - origin.y);
      const end = Math.hypot(strip.bx - origin.x, strip.by - origin.y);
      expect(end - start).toBeGreaterThanOrEqual(strip.headSize);
    }
  });

  it("fans stubs at least stub-gap-deg apart", () => {
    const fanned = fanAngles([0.1, 0.12, 0.13, 2], TOKENS.stubGapDeg);
    const sorted = [...fanned].sort((a, b) => a - b);
    for (let k = 1; k < sorted.length; k += 1) expect(sorted[k]! - sorted[k - 1]!).toBeGreaterThanOrEqual((TOKENS.stubGapDeg * Math.PI) / 180 - 1e-9);
  });

  it("drops a stub label that is not whole", () => {
    const model = modelOf([["d0c0", "d1c0"], ["d0c0", "d5c0"]]);
    const free = { minX: 350, minY: 20, maxX: 650, maxY: 300 };
    const long = (text: string) => (text.startsWith("Domain 5") ? 900 : text.length * 6);
    const { result, out } = run(model, { freeRect: free, measureText: long, viewportWidth: 4000, viewportHeight: 4000 });
    expect(result.stubs.map((s) => s.text)).toEqual(["Domain 1 →1"]);
    expect(out.strips.map((s) => s.flowKey)).toEqual(["d0\0d1"]);
    expect(result.drawn).toEqual(["d0\0d1"]);
  });

  it("draws no stub whose stroke would cross a placed name", () => {
    const model = modelOf([["d0c0", "d1c0"], ["d0c0", "d5c0"]]);
    const free = { minX: 350, minY: 20, maxX: 650, maxY: 300 };
    const open = run(model, { freeRect: free, viewportWidth: 4000, viewportHeight: 4000 });
    expect(open.result.stubs.length).toBeGreaterThan(0);
    const blocked = run(model, { freeRect: free, viewportWidth: 4000, viewportHeight: 4000, avoidTexts: [{ minX: 0, minY: 0, maxX: 4000, maxY: 4000 }] });
    expect(blocked.result.stubs).toEqual([]);
    expect(blocked.out.strips).toEqual([]);
  });

  it("draws nothing at presence 0, and waits for the later end's appear", () => {
    const model = modelOf([["d0c0", "d3c0"], ["d0c0", "d2c0"]]);
    expect(run(model, { focusId: "d0" }).out.strips.some((s) => s.flowKey.includes("d2"))).toBe(true);
    expect(run(model, { focusId: "d0", chordPresence: 0 }).out.strips).toHaveLength(0);
    expect(run(model, { focusId: "d0", appearOf: () => TOKENS.chordArrival }).out.strips).toHaveLength(0);
    const late = run(model, { focusId: "d0", appearOf: (id) => (id === "d2" ? 0.5 : 1) }).out.strips;
    expect(late.some((s) => s.flowKey.includes("d2"))).toBe(false);
    expect(late.length).toBeGreaterThan(0);
  });

  it("crossfades to the midpoint ink at inkMix 0.5", () => {
    const model = modelOf([["d0c0", "d3c0"]]);
    const { out, input } = run(model, { focusId: "d0", previous: resolveDialAttention(model, null, null), inkMix: 0.5 });
    expect(out.inks[out.strips[0]!.ink]).toBe(crossfadeInk(input.inks.flow, input.inks.domainRim, 0.5));
  });

  it("resolves the entered domain's capabilities, sliding from the chip", () => {
    const model = modelOf(BASE);
    const free = { minX: 0, minY: 0, maxX: 1000, maxY: 800 };
    const scale = (TOKENS.resolve + 6) / TOKENS.pitch;
    const toScreen = (x: number, y: number) => ({ x: (x - 0) * scale + 500, y: (y + RING) * scale + 400 });
    const scene = sceneOf(model);
    const nodeScreen = (id: string) => { const p = scene.positions.get(id); return p ? toScreen(p.x, p.y) : null; };
    const { result, out } = run(model, { scale, toScreen, nodeScreen, freeRect: free, resolution: { entered: "d0", resolved: true, endpointSlide: 0.5 } });
    expect(result.links.some((l) => l.u.startsWith("d0c") || l.v.startsWith("d0c"))).toBe(true);
    const chip = nodeScreen("d0")!;
    const cap = nodeScreen("d0c0")!;
    const mid = { x: (chip.x + cap.x) / 2, y: (chip.y + cap.y) / 2 };
    const fromCap = out.strips.filter((s) => s.flowKey.startsWith("d0c0\0"));
    expect(fromCap.length).toBeGreaterThan(0);
    expect(fromCap.some((s) => near({ x: s.ax, y: s.ay }, mid, 20) || near({ x: s.bx, y: s.by }, mid, 20))).toBe(true);
  });

  it("draws no two resting lines across each other once the budget chooses", () => {
    const all: [string, string][] = [];
    for (let i = 0; i < DOMAINS; i += 1) {
      for (let j = i + 1; j < DOMAINS; j += 1) for (let k = 0; k <= (i * 7 + j * 3) % 4; k += 1) all.push([`d${i}c${k % 2}`, `d${j}c${(k + 1) % 2}`]);
    }
    const model = modelOf(all);
    expect(model.flows.filter((f) => !f.relatesOnly).length).toBeGreaterThan(TOKENS.restLinksMin);
    const { out, result } = run(model);
    const rest = out.strips.filter((s) => s.role === "chord");
    expect(rest.length).toBeGreaterThan(DOMAINS / 2);
    expect(countCrossings(sampleStrips(rest), 1000, 800)).toBe(0);
    expect(result.budget.shown).toBeLessThan(TOKENS.restLinksMin);
  });

  it("paints no ink outside the token set", () => {
    const inks = resolveDialInks(MAP, TOKENS);
    const allowed = new Set(Object.values(inks));
    const model = modelOf(BASE, [["d2", "d6"]]);
    const attentions: (DialAttention | null)[] = [null, resolveDialAttention(model, null, "d0"), resolveDialAttention(model, null, "d1c0")];
    for (const attention of attentions) {
      for (const free of [WIDE, { minX: 300, minY: 20, maxX: 700, maxY: 330 }]) {
        const { out } = run(model, { attention: attention ?? resolveDialAttention(model, null, null), freeRect: free });
        for (const ink of out.inks) expect(allowed.has(ink)).toBe(true);
      }
    }
    expect(inks.flowReceded).toBe(mixOver(MAP.edgeDepends, inks.bg, MAP.egoRestAlpha));
  });
});
