import { describe, expect, it } from "vitest";

import type { ForceEdgeInput, ForceSeedNode } from "./body-graph";
import { MAX_RELAXED_BODIES } from "./bounded-scope";
import { createForceSimulation, type ForceSimulation } from "./force-simulation";

const seeds: ForceSeedNode[] = [
  { id: "root", x: 0, y: 0 },
  { id: "a", x: 100, y: 0 },
  { id: "b", x: 0, y: 100 },
  { id: "c", x: -100, y: 0 },
  { id: "d", x: 0, y: -100 },
];
const edges: ForceEdgeInput[] = [
  { source: "root", target: "a" },
  { source: "root", target: "b" },
  { source: "root", target: "c" },
  { source: "root", target: "d" },
  { source: "a", target: "b" },
];

/** Two hubs with leaves, one leaf between them: the shape of a small map. */
const SMALL_MAP: [string, [number, number]][] = [
  ["hub", [0, 0]], ["b1", [160, 20]], ["b2", [30, 170]], ["b3", [-150, 60]], ["b4", [-40, -165]],
  ["far", [420, 40]], ["f1", [560, 110]], ["f2", [470, 190]], ["f3", [380, -120]], ["shared", [260, 130]],
];
const SMALL_MAP_TIES = [
  ["hub", "b1"], ["hub", "b2"], ["hub", "b3"], ["hub", "b4"], ["hub", "far"],
  ["far", "f1"], ["far", "f2"], ["far", "f3"], ["far", "shared"], ["b1", "shared"],
];
/** Where graphology's ForceAtlas2, which moved the map before this module, left them after the drag below. */
const RECORDED_AFTER_DRAG: Record<string, [number, number]> = {
  hub: [269.704, 74.916], b1: [162.370, 22.686], b2: [32.111, 166.947], b3: [-146.057, 59.466], b4: [-37.209, -162.364],
  far: [417.281, 41.304], f1: [556.462, 108.160], f2: [468.751, 186.232], f3: [381.059, -116.168], shared: [259.442, 126.327],
};

/** A copy: the simulation writes its answer over on the next read. */
const placesOf = (sim: ForceSimulation, only?: ReadonlySet<string>) =>
  new Map([...sim.positions(only)].map(([id, { x, y }]) => [id, { x, y }]));

describe("createForceSimulation", () => {
  it("leaves seed positions untouched when ticked with 0 iterations", () => {
    const sim = createForceSimulation(seeds, edges);
    sim.tick(0);
    const pos = placesOf(sim);
    expect(pos.get("a")).toEqual({ x: 100, y: 0 });
    expect(pos.get("root")).toEqual({ x: 0, y: 0 });
  });

  it("is deterministic — identical seeds + edges + iteration count give identical positions", () => {
    const a = createForceSimulation(seeds, edges);
    const b = createForceSimulation(seeds, edges);
    a.tick(20);
    b.tick(20);
    const pa = placesOf(a);
    const pb = placesOf(b);
    for (const id of ["root", "a", "b", "c", "d"]) {
      expect(pa.get(id)).toEqual(pb.get(id));
    }
  });

  it("actually moves nodes (relaxation happens) after enough iterations", () => {
    const sim = createForceSimulation(seeds, edges);
    sim.tick(30);
    const pos = placesOf(sim);
    const moved = Math.hypot((pos.get("a")!.x - 100), pos.get("a")!.y - 0);
    expect(moved).toBeGreaterThan(0.01);
  });

  it("holds a pinned node fixed at its pin coordinate across ticks while neighbors reflow", () => {
    const sim = createForceSimulation(seeds, edges);
    sim.pin("a", 500, 500);
    sim.tick(15);
    const pos = placesOf(sim);
    expect(pos.get("a")).toEqual({ x: 500, y: 500 });
    expect(pos.get("root")).not.toEqual({ x: 0, y: 0 });
  });

  it("lets a released node settle again (no longer restamped)", () => {
    const sim = createForceSimulation(seeds, edges);
    sim.pin("a", 500, 500);
    sim.tick(10);
    sim.clearPin();
    sim.tick(10);
    const pos = placesOf(sim);
    expect(pos.get("a")).not.toEqual({ x: 500, y: 500 });
  });

  /** A release settle relaxes only the given set; far nodes stay put. */
  it("restricts a tick to an explicit id set — nodes outside it are unchanged", () => {
    const sim = createForceSimulation(seeds, edges);
    const before = placesOf(sim);
    sim.tick(15, new Set(["root", "a"]));
    const after = placesOf(sim);
    expect(after.get("b")).toEqual(before.get("b"));
    expect(after.get("c")).toEqual(before.get("c"));
    expect(after.get("d")).toEqual(before.get("d"));
  });

  it("still lets the restricted set itself move", () => {
    const sim = createForceSimulation(seeds, edges);
    sim.pin("a", 500, 500);
    sim.tick(15, new Set(["root", "a"]));
    const pos = placesOf(sim);
    expect(pos.get("a")).toEqual({ x: 500, y: 500 });
    expect(pos.get("root")).not.toEqual({ x: 0, y: 0 });
  });

  it("with no restriction (undefined/null), every node is free to move as before", () => {
    const sim = createForceSimulation(seeds, edges);
    sim.tick(30);
    const pos = placesOf(sim);
    const moved = Math.hypot(pos.get("a")!.x - 100, pos.get("a")!.y - 0);
    expect(moved).toBeGreaterThan(0.01);
  });

  it("survives coincident seed positions without emitting NaN", () => {
    const stacked: ForceSeedNode[] = [
      { id: "x", x: 0, y: 0 },
      { id: "y", x: 0, y: 0 },
      { id: "z", x: 0, y: 0 },
    ];
    const sim = createForceSimulation(stacked, [{ source: "x", target: "y" }]);
    sim.tick(20);
    for (const [, p] of placesOf(sim)) {
      expect(Number.isFinite(p.x)).toBe(true);
      expect(Number.isFinite(p.y)).toBe(true);
    }
  });

  it("matches fresh graphs across repeated, reordered, mutated and unrestricted scopes", () => {
    const graphSeeds = [...seeds, { id: "공유", x: 170, y: 90 }, seeds[0]];
    const graphEdges = [...edges, edges[0], { source: "b", target: "공유" },
      { source: "공유", target: "root" }, { source: "a", target: "a" },
      { source: "missing", target: "root" }];
    const sim = createForceSimulation(graphSeeds, graphEdges);
    let expected = placesOf(sim);
    const scope = new Set(["root", "a", "b", "missing"]);
    const scopes = [scope, scope, new Set(["b", "a", "root"]), null,
      scope, new Set(["공유"]), new Set<string>(), new Set(["missing"]), scope];
    for (let step = 0; step < scopes.length * 4; step += 1) {
      if (step % 4 === 0) {
        if (scope.has("b")) scope.delete("b");
        else scope.add("b");
      }
      const fresh = createForceSimulation(
        [...expected].map(([id, position]) => ({ id, ...position })), graphEdges,
      );
      if (step % 3 !== 0) {
        sim.pin("a", 500 + step * 5, 400 - step);
        fresh.pin("a", 500 + step * 5, 400 - step);
      } else {
        sim.clearPin();
      }
      const active = scopes[step % scopes.length];
      sim.tick(2, active);
      fresh.tick(2, active);
      expected = placesOf(fresh);
      expect(placesOf(sim)).toEqual(expected);
    }
  });

  it.each([{ input: [] }, { input: [{ id: "only", x: 30, y: 40 }] }])("keeps empty and single-node scopes finite", ({ input }) => {
    const sim = createForceSimulation(input, []);
    for (let i = 0; i < 3; i += 1) sim.tick(1, new Set(["only", "missing"]));
    expect(placesOf(sim).size).toBe(input.length);
    for (const position of placesOf(sim).values()) {
      expect(Number.isFinite(position.x) && Number.isFinite(position.y)).toBe(true);
    }
  });

  it("keeps the pull the map has always had: two hubs after a recorded drag", () => {
    const places = new Map(SMALL_MAP);
    const ties = SMALL_MAP_TIES.map(([source, target]) => ({ source, target }));
    const sim = createForceSimulation([...places].map(([id, [x, y]]) => ({ id, x, y })), ties);
    const everyone = new Set(places.keys());
    sim.pin("hub", 0, 0);
    for (let frame = 1; frame <= 90; frame += 1) {
      sim.movePin(frame * 3, Math.round(80 * Math.sin(frame / 12)));
      sim.tick(frame % 10 === 0 ? 3 : 1, everyone);
    }
    sim.clearPin();
    for (let frame = 0; frame < 30; frame += 1) sim.tick(1, everyone);
    const now = sim.positions();
    for (const [id, [x, y]] of Object.entries(RECORDED_AFTER_DRAG)) {
      const { x: nowX, y: nowY } = now.get(id)!;
      expect(Math.hypot(nowX - x, nowY - y), id).toBeLessThan(0.1);
    }
  });

  it("parts concepts that share one place", () => {
    const sim = createForceSimulation([{ id: "x", x: 5, y: 5 }, { id: "y", x: 5, y: 5 }], []);
    sim.tick(20);
    const { x, y } = Object.fromEntries(sim.positions());
    expect(y.x).toBeGreaterThan(x.x);
  });

  it("ignores a place that is no number, from a seed, a pin or a hand", () => {
    const sim = createForceSimulation([...seeds, { id: "nowhere", x: Number.NaN, y: 0 }], [...edges, { source: "a", target: "nowhere" }]);
    expect(sim.hasNode("nowhere")).toBe(false);
    sim.pin("a", 120, 10);
    sim.movePin(Number.NaN, 4);
    sim.tick(5);
    expect(sim.positions().get("a")).toEqual({ x: 120, y: 10 });
    for (const { x, y } of sim.positions().values()) expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
  });

  it("starts again from new places as a simulation made from them would", () => {
    const used = createForceSimulation(seeds, edges);
    used.pin("a", 300, -40);
    used.tick(12);
    const moved = seeds.map(({ id, x, y }) => ({ id, x: x * 1.5, y: y - 20 }));
    used.reseed(moved);
    const fresh = createForceSimulation(moved, edges);
    used.tick(9);
    fresh.tick(9);
    expect(used.positions()).toEqual(fresh.positions());
  });

  it("answers the same question without a new Map or new points", () => {
    const sim = createForceSimulation(seeds, edges);
    const first = sim.positions(new Set(["root", "a"]));
    const point = first.get("a");
    sim.pin("a", 140, 10);
    const second = sim.positions(new Set(["root", "a"]));
    expect(second).toBe(first);
    expect(second.get("a")).toBe(point);
    expect(point).toEqual({ x: 140, y: 10 });
    expect([...sim.positions(new Set(["b"])).keys()]).toEqual(["b"]);
  });
});

describe("a neighbourhood past the limit", () => {
  const OVER = MAX_RELAXED_BODIES + 88;
  const id = (index: number) => `c${String(index).padStart(4, "0")}`;
  const crowd: ForceSeedNode[] = Array.from({ length: OVER }, (_, index) => ({ id: id(index), x: (index % 25) * 40, y: Math.floor(index / 25) * 40 }));
  const spokes: ForceEdgeInput[] = crowd.slice(1).map((leaf) => ({ source: id(0), target: leaf.id }));
  const all = new Set(crowd.map((concept) => concept.id));
  const movedBy = (sim: ForceSimulation) =>
    new Set([...placesOf(sim)].filter(([key, place]) => {
      const start = crowd.find((concept) => concept.id === key)!;
      return place.x !== start.x || place.y !== start.y;
    }).map(([key]) => key));

  it("relaxes the nearest and leaves the rest exactly where they stand, while held and after", () => {
    const sim = createForceSimulation(crowd, spokes);
    sim.pin(id(0), 12, 9);
    for (let frame = 0; frame < 5; frame += 1) sim.tick(1, all);
    const nearest = new Set(crowd.slice(0, MAX_RELAXED_BODIES).map((concept) => concept.id));
    expect(movedBy(sim)).toEqual(nearest);
    sim.clearPin();
    for (let frame = 0; frame < 5; frame += 1) sim.tick(1, all);
    expect(movedBy(sim)).toEqual(nearest);
  });

  it("makes no concept jump as the scope grows past the limit and shrinks again", () => {
    const sim = createForceSimulation(crowd, spokes);
    sim.pin(id(0), 12, 9);
    let before = placesOf(sim);
    for (let frame = 0; frame < 60; frame += 1) {
      const size = MAX_RELAXED_BODIES - 30 + Math.round(60 * Math.sin((frame / 60) * Math.PI));
      sim.tick(1, new Set(crowd.slice(0, size).map((concept) => concept.id)));
      const after = placesOf(sim);
      for (const [key, place] of after) expect(Math.hypot(place.x - before.get(key)!.x, place.y - before.get(key)!.y)).toBeLessThan(0.1);
      before = after;
    }
  });
});
