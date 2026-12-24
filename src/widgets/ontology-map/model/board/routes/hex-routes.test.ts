import type { MapConcept, MapRelation } from "@/shared/lib/open-vault/view-layout/map-graph";
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { layOutHexBoard } from "../../../../../../tests/helpers/view-layouts";
import { layCanals } from "../hex-canals.fixture";
import type { HexBoard, HexBoardLayout } from "../hex-board-shapes";
import { dogfoodGraph, syntheticGraph } from "../hex-graphs.fixture";
import { hexHalfWidthAt, SQRT3 } from "../hex-grid";
import { closedNodes, HexFocusRoutes, HexRouteRun, HexRouter, type HexRouteJob } from "./hex-routes";

function board(capabilityCount: number, domainCount: number): HexBoard {
  const nodes: MapConcept[] = [{ id: "project:p", label: "Project", kind: "project" }];
  const edges: MapRelation[] = [];
  for (let d = 0; d < domainCount; d++) {
    nodes.push({ id: `domain:d${d}`, label: `Domain ${d}`, kind: "domain" });
    edges.push({ source: "project:p", target: `domain:d${d}`, relationType: "contains" });
  }
  for (let c = 0; c < capabilityCount; c++) {
    const id = `capability:c${c}`;
    nodes.push({ id, label: `Capability ${c}`, kind: "capability" });
    edges.push({ source: `domain:d${c % domainCount}`, target: id, relationType: "contains" });
    for (const hop of [7, 31, 113]) {
      if (c < hop) continue;
      edges.push({ source: id, target: `capability:c${(c * hop) % c}`, relationType: "depends_on" });
    }
  }
  return layOutHexBoard(nodes, edges);
}

const shape = (routes: readonly { nodes: readonly number[]; sourceId: string; targetId: string; stub?: boolean }[]) =>
  routes.map((r) => ({ nodes: [...r.nodes], sourceId: r.sourceId, targetId: r.targetId, stub: r.stub === true }));

afterEach(() => {
  vi.restoreAllMocks();
});

describe("routes laid a slice at a time", () => {
  const { layout, lattice } = board(220, 9);
  const hub = layout.capabilities.reduce((best, c) =>
    layout.dependencies.filter((d) => d.to === c.id).length > layout.dependencies.filter((d) => d.to === best.id).length ? c : best,
  );
  const jobs: HexRouteJob<"need" | "use">[] = [
    ...layout.dependencies.filter((d) => d.from === hub.id).map((d) => ({ from: [hub.id], to: [d.to], bundle: "need", role: "need" as const })),
    ...layout.dependencies.filter((d) => d.to === hub.id).map((d) => ({ from: [d.from], to: [hub.id], bundle: "use", role: "use" as const })),
  ];

  it("lay the same routes as one call, one route per slice when every route outlasts the budget", () => {
    expect(jobs.length).toBeGreaterThan(5);
    const whole = new HexRouter(lattice, 1.15, null);
    const laid = jobs.map((j) => whole.route(j.from, j.to, j.bundle));
    const expected = laid.filter((r) => r !== null);

    const run = new HexRouteRun(lattice, jobs, 1.15, null);
    let time = 0;
    const clock = () => (time += 10);
    let slices = 0;
    while (!run.advance(time + 1, clock)) slices += 1;
    expect(slices + 1).toBe(jobs.length);
    expect(shape(run.routes)).toEqual(shape(expected));
    expect(run.routes.map((r) => r.role)).toEqual(jobs.filter((_, i) => laid[i] !== null).map((j) => j.role));
  });
});

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
}

function seededBoard(caps: number, doms: number, seed: number, hub: boolean): HexBoard {
  const r = seeded(seed);
  const nodes: MapConcept[] = [{ id: "project:p", label: "P", kind: "project" }];
  const edges: MapRelation[] = [];
  for (let d = 0; d < doms; d++) {
    nodes.push({ id: `domain:d${d}`, label: `D${d}`, kind: "domain" });
    edges.push({ source: "project:p", target: `domain:d${d}`, relationType: "contains" });
  }
  for (let c = 0; c < caps; c++) {
    nodes.push({ id: `capability:c${c}`, label: `C${c}`, kind: "capability" });
    edges.push({ source: `domain:d${Math.floor(r() * doms)}`, target: `capability:c${c}`, relationType: "contains" });
  }
  for (let c = 0; c < caps; c++) {
    const k = Math.floor(r() * 4);
    for (let j = 0; j < k; j++) {
      const t = Math.floor(r() * caps);
      if (t !== c) edges.push({ source: `capability:c${c}`, target: `capability:c${t}`, relationType: "depends_on" });
    }
    if (hub && c > 0) edges.push({ source: `capability:c${c}`, target: "capability:c0", relationType: "depends_on" });
  }
  return layOutHexBoard(nodes, edges);
}

describe("the router against the one it replaced", () => {
  const golden: [number, number, number, boolean, number, { routes: number; canals: number; hash: string }][] = [
    [40, 3, 4, true, 0, { routes: 196, canals: 3, hash: "b522aeff72ae9196a46188eb" }],
    [300, 12, 6, false, 0.15, { routes: 188, canals: 66, hash: "c7bcdc1ec984d93f8ee07f99" }],
    [300, 12, 7, true, 0.35, { routes: 258, canals: 66, hash: "f5041521e206cbd9c96db5ee" }],
    [800, 30, 8, true, 0.05, { routes: 230, canals: 399, hash: "4da8a5bddda95d1980fc2747" }],
  ];

  it.each(golden)("lays every route and canal of a %i-capability board exactly as before", (caps, doms, seed, hub, blockFrac, expected) => {
    const { layout, lattice } = seededBoard(caps, doms, seed, hub);
    const r = seeded(seed * 7 + 1);
    const blocked = blockFrac > 0 ? new Uint8Array(lattice.xs.length) : null;
    if (blocked) for (let i = 0; i < blocked.length; i++) if (r() < blockFrac) blocked[i] = 1;
    const hash = createHash("sha256");
    let routes = 0;
    for (const tile of layout.capabilities.slice(0, 60)) {
      const router = new HexRouter(lattice, 1.15, blocked);
      for (const d of layout.dependencies.filter((x) => x.from === tile.id)) {
        const route = router.route([tile.id], [d.to], `need:${layout.byId.get(d.to)?.domainId}`);
        hash.update(JSON.stringify(route ? [route.nodes, route.sourceId, route.targetId, route.stub === true] : null));
        routes += 1;
      }
      for (const d of layout.dependencies.filter((x) => x.to === tile.id)) {
        const route = router.route([d.from], [tile.id], "use");
        hash.update(JSON.stringify(route ? [route.nodes, route.sourceId, route.targetId, route.stub === true] : null));
        routes += 1;
      }
    }
    const canals = layCanals(layout, lattice, blocked, Infinity).map((c) => [c.nodes, c.sourceId, c.targetId, c.stub === true, c.count, c.twoWay]);
    hash.update(JSON.stringify(canals));
    expect({ routes, canals: canals.length, hash: hash.digest("hex").slice(0, 24) }).toEqual(expected);
  });
});

describe("a focus's routes across route frames", () => {
  const { layout, lattice } = board(220, 9);
  const jobsFor = (id: string): HexRouteJob<"need" | "use">[] => [
    ...layout.dependencies.filter((d) => d.from === id).map((d) => ({ from: [id], to: [d.to], bundle: "need", role: "need" as const })),
    ...layout.dependencies.filter((d) => d.to === id).map((d) => ({ from: [d.from], to: [id], bundle: "use", role: "use" as const })),
  ];
  const busiest = [...layout.capabilities].sort((a, b) => jobsFor(b.id).length - jobsFor(a.id).length);

  it("keep the last laid routes while a new frame lays them, and drop them for a new focus", () => {
    const focusA = { id: busiest[0]!.id };
    const jobsA = jobsFor(focusA.id);
    expect(jobsA.length).toBeGreaterThan(3);
    const layer = new HexFocusRoutes<"need" | "use">();
    const first = layer.lay(lattice, focusA, jobsA, null, 1.15, Infinity);
    expect(first.pending).toBe(false);
    expect(first.routes.length).toBeGreaterThan(0);

    let time = 0;
    const slow = () => (time += 10);
    const moved = new Uint8Array(lattice.xs.length);
    const relaying = layer.lay(lattice, focusA, jobsA, moved, 1.15, 1, slow);
    expect(relaying.pending).toBe(true);
    expect(relaying.routes).toBe(first.routes);

    let settled = relaying;
    while (settled.pending) settled = layer.lay(lattice, focusA, jobsA, moved, 1.15, time + 1, slow);
    expect(shape(settled.routes)).toEqual(shape(first.routes));

    const focusB = { id: focusA.id };
    const switching = layer.lay(lattice, focusB, jobsFor(focusB.id), moved, 1.15, time + 1, slow);
    expect(switching.pending).toBe(true);
    expect(switching.routes).toEqual([]);
  });
});

/** Whether a point at offset (dx, dy) from a flat-topped tile's centre lies on its face. */
function insideHex(dx: number, dy: number, radius: number): boolean {
  const ay = Math.abs(dy);
  if (ay > (radius * SQRT3) / 2) return false;
  return Math.abs(dx) <= hexHalfWidthAt(radius, ay);
}

describe("hex board router", () => {
  const offFaces = (layout: HexBoardLayout, route: { points: { x: number; y: number }[] }, R: number) => {
    // Face = R − gutter.
    const face = (R - (R >= 44 ? 4 : R >= 28 ? 3 : 1.5)) / R;
    const bad: string[] = [];
    for (let i = 0; i < route.points.length - 1; i++) {
      const a = route.points[i]!;
      const b = route.points[i + 1]!;
      for (let s = 0; s <= 20; s++) {
        const x = a.x + ((b.x - a.x) * s) / 20;
        const y = a.y + ((b.y - a.y) * s) / 20;
        for (const t of layout.tiles) if (insideHex(x - t.x, y - t.y, face * 0.999)) bad.push(`${t.id} @ ${x.toFixed(2)},${y.toFixed(2)}`);
      }
    }
    return bad;
  };

  it("routes every dogfood dependency without entering a tile", () => {
    const { nodes, edges } = dogfoodGraph();
    const { layout, lattice } = layOutHexBoard(nodes, edges);
    const router = new HexRouter(lattice);
    let routed = 0;
    for (const d of layout.dependencies) {
      const route = router.route([d.from], [d.to], `need:${layout.byId.get(d.to)!.domainId}`);
      expect(route, `${d.from} → ${d.to}`).not.toBeNull();
      expect(route!.sourceId).toBe(d.from);
      expect(route!.targetId).toBe(d.to);
      for (const R of [8, 30, 55]) expect(offFaces(layout, route!, R)).toEqual([]);
      routed++;
    }
    expect(routed).toBe(layout.dependencies.length);
  });

  it("routes canals region to region without entering a tile", () => {
    const { nodes, edges } = syntheticGraph(300, 18);
    const { layout, lattice } = layOutHexBoard(nodes, edges);
    const router = new HexRouter(lattice, 1.8);
    for (const canal of layout.canals.slice(0, 14)) {
      const a = layout.regions.find((r) => r.domainId === canal.fromDomain)!;
      const b = layout.regions.find((r) => r.domainId === canal.toDomain)!;
      const route = router.route([a.domainId, ...a.capabilityIds], [b.domainId, ...b.capabilityIds], `${a.domainId}>${b.domainId}`);
      expect(route).not.toBeNull();
      expect(offFaces(layout, route!, 8)).toEqual([]);
    }
  });

  it("routes into one region share a trunk", () => {
    const { nodes, edges } = dogfoodGraph();
    const { layout, lattice } = layOutHexBoard(nodes, edges);
    // Two sources in one region, one target region: a second route of the same bundle runs along the first.
    const shared = (from: readonly string[], target: string, bundleB: string) => {
      const router = new HexRouter(lattice);
      const a = router.route([from[0]!], [target], "T")!;
      const b = router.route([from[3]!], [target], bundleB)!;
      const edgesOf = (r: typeof a) => new Set(r.nodes.slice(0, -1).map((n, i) => `${Math.min(n, r.nodes[i + 1]!)}-${Math.max(n, r.nodes[i + 1]!)}`));
      const ea = edgesOf(a);
      return [...edgesOf(b)].filter((e) => ea.has(e)).length;
    };
    let bundled = 0;
    let apart = 0;
    for (const region of layout.regions.filter((r) => r.capabilityIds.length >= 4)) {
      for (const target of layout.regions.filter((r) => r.domainId !== region.domainId)) {
        const [same, other] = ["T", "other"].map((bundle) => shared(region.capabilityIds, target.domainId, bundle)) as [number, number];
        expect(same, `${region.domainId} into ${target.domainId}`).toBeGreaterThanOrEqual(other);
        bundled += same;
        apart += other;
      }
    }
    expect(bundled).toBeGreaterThan(apart);
  });

  it("never enters a closed node: with the strip above the board closed, routes stay under it", () => {
    const { nodes, edges } = dogfoodGraph();
    const { layout, lattice } = layOutHexBoard(nodes, edges);
    const b = layout.bounds;
    // The strip above the top row is chrome (the tool lane), so it is closed.
    const top = b.minY + 0.5;
    const closed = closedNodes(lattice, (_x, y) => y >= top);
    const open = new HexRouter(lattice, 1.15);
    const shut = new HexRouter(lattice, 1.15, closed);
    let aboveBefore = 0;
    let routed = 0;
    for (const d of layout.dependencies) {
      const before = open.route([d.from], [d.to], "x");
      if (before && before.points.some((p) => p.y < top)) aboveBefore += 1;
      const r = shut.route([d.from], [d.to], "x");
      if (!r) continue;
      routed += 1;
      expect(r.nodes.every((n) => !closed[n]), `${d.from} -> ${d.to} entered a closed node`).toBe(true);
      expect(r.points.every((p) => p.y >= top)).toBe(true);
      expect(offFaces(layout, r, 30)).toEqual([]);
    }
    expect(aboveBefore).toBeGreaterThan(0);
    expect(routed).toBeGreaterThan(layout.dependencies.length * 0.8);
  });

  it("runs a stub toward a target it cannot reach, never an arrival", () => {
    const { nodes, edges } = dogfoodGraph();
    const { layout, lattice } = layOutHexBoard(nodes, edges);
    const cut = layout.bounds.maxX - (layout.bounds.maxX - layout.bounds.minX) / 3;
    const closed = closedNodes(lattice, (x) => x <= cut);
    const dep = layout.dependencies.find((d) => layout.byId.get(d.from)!.x < cut - 4 && layout.byId.get(d.to)!.x > cut + 1.5);
    expect(dep, "a dependency crossing the cut").toBeTruthy();
    const r = new HexRouter(lattice, 1.15, closed).route([dep!.from], [dep!.to], "x");
    expect(r).not.toBeNull();
    expect(r!.stub).toBe(true);
    expect(r!.targetId).toBe(dep!.to);
    expect(r!.nodes.every((n) => !closed[n])).toBe(true);
    const target = layout.byId.get(dep!.to)!;
    const first = r!.points[0]!;
    const last = r!.points[r!.points.length - 1]!;
    expect(Math.hypot(last.x - target.x, last.y - target.y)).toBeLessThan(Math.hypot(first.x - target.x, first.y - target.y) - 1);
  });
});
