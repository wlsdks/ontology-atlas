import { describe, expect, it } from "vitest";

import {
  createDragRelaxation,
  MAX_RELAXED_BODIES,
  type DragRelation,
  type DragRelaxationWork,
  type DragSeed,
} from "./neighbourhood-relax";

const seeds: DragSeed[] = [
  { id: "root", x: 0, y: 0 },
  { id: "a", x: 100, y: 0 },
  { id: "b", x: 0, y: 100 },
  { id: "c", x: -100, y: 0 },
  { id: "d", x: 0, y: -100 },
];
const relations: DragRelation[] = [
  { source: "root", target: "a" },
  { source: "root", target: "b" },
  { source: "root", target: "c" },
  { source: "root", target: "d" },
  { source: "a", target: "b" },
];

function tickTimes(relaxation: ReturnType<typeof createDragRelaxation>, frames: number, scope?: ReadonlySet<string> | null) {
  for (let frame = 0; frame < frames; frame += 1) relaxation.tick(3, scope);
}

/** A hub with `count - 1` spokes on a golden-angle spiral, the shape a hub drag relaxes. */
function hubFixture(count: number): { seeds: DragSeed[]; relations: DragRelation[] } {
  const hubSeeds: DragSeed[] = [{ id: "hub", x: 0, y: 0 }];
  const hubRelations: DragRelation[] = [];
  for (let i = 1; i < count; i += 1) {
    const angle = i * 2.399963;
    const radius = 12 * Math.sqrt(i);
    hubSeeds.push({ id: `spoke:${i}`, x: Math.cos(angle) * radius, y: Math.sin(angle) * radius });
    hubRelations.push({ source: "hub", target: `spoke:${i}` });
  }
  return { seeds: hubSeeds, relations: hubRelations };
}

describe("createDragRelaxation", () => {
  it("leaves seed positions untouched when ticked with 0 iterations", () => {
    const relaxation = createDragRelaxation(seeds, relations);
    relaxation.tick(0);
    expect(relaxation.positions().get("a")).toEqual({ x: 100, y: 0 });
    expect(relaxation.positions().get("root")).toEqual({ x: 0, y: 0 });
  });

  it("gives equal positions for equal seeds, relations and iteration counts", () => {
    const first = createDragRelaxation(seeds, relations);
    const second = createDragRelaxation(seeds, relations);
    for (const relaxation of [first, second]) {
      relaxation.pin("a", 300, 40);
      tickTimes(relaxation, 4);
      relaxation.movePin(320, 60);
      tickTimes(relaxation, 4, new Set(["a", "root", "b"]));
    }
    expect(first.positions()).toEqual(second.positions());
  });

  it("moves the bodies it relaxes", () => {
    const relaxation = createDragRelaxation(seeds, relations);
    tickTimes(relaxation, 10);
    const a = relaxation.positions().get("a")!;
    expect(Math.hypot(a.x - 100, a.y)).toBeGreaterThan(0.01);
  });

  it("holds a pin across ticks while its neighbours follow it", () => {
    const relaxation = createDragRelaxation(seeds, relations);
    relaxation.pin("a", 500, 500);
    tickTimes(relaxation, 5);
    relaxation.movePin(520, 480);
    tickTimes(relaxation, 5);
    const positions = relaxation.positions();
    expect(positions.get("a")).toEqual({ x: 520, y: 480 });
    expect(relaxation.pinnedId()).toBe("a");
    const root = positions.get("root")!;
    expect(root.x).toBeGreaterThan(0);
    expect(root.y).toBeGreaterThan(0);
  });

  it("lets a released body move again", () => {
    const relaxation = createDragRelaxation(seeds, relations);
    relaxation.pin("a", 500, 500);
    tickTimes(relaxation, 4);
    relaxation.clearPin();
    expect(relaxation.pinnedId()).toBeNull();
    tickTimes(relaxation, 4);
    expect(relaxation.positions().get("a")).not.toEqual({ x: 500, y: 500 });
  });

  it("ignores a pin or a move for an id it does not hold", () => {
    const relaxation = createDragRelaxation(seeds, relations);
    relaxation.pin("missing", 1, 1);
    relaxation.movePin(2, 2);
    expect(relaxation.pinnedId()).toBeNull();
    expect(relaxation.hasNode("missing")).toBe(false);
    expect(relaxation.hasNode("root")).toBe(true);
  });

  it("returns only the asked ids from positions(only), skipping unknown ones", () => {
    const relaxation = createDragRelaxation(seeds, relations);
    const positions = relaxation.positions(new Set(["b", "missing", "root"]));
    expect([...positions.keys()]).toEqual(["b", "root"]);
    expect(relaxation.positions(new Set()).size).toBe(0);
  });

  it("moves nothing outside a restricted tick's set", () => {
    const relaxation = createDragRelaxation(seeds, relations);
    const before = relaxation.positions();
    relaxation.pin("a", 500, 500);
    tickTimes(relaxation, 5, new Set(["root", "a"]));
    const after = relaxation.positions();
    for (const id of ["b", "c", "d"]) expect(after.get(id)).toEqual(before.get(id));
    expect(after.get("a")).toEqual({ x: 500, y: 500 });
    expect(after.get("root")).not.toEqual(before.get("root"));
  });

  it("keeps coincident seeds finite and parts them", () => {
    const stacked: DragSeed[] = [
      { id: "x", x: 0, y: 0 },
      { id: "y", x: 0, y: 0 },
      { id: "z", x: 0, y: 0 },
    ];
    const relaxation = createDragRelaxation(stacked, [{ source: "x", target: "y" }]);
    tickTimes(relaxation, 7);
    const positions = [...relaxation.positions().values()];
    expect(positions).toHaveLength(3);
    for (const position of positions) expect(Number.isFinite(position.x) && Number.isFinite(position.y)).toBe(true);
    expect(new Set(positions.map(position => `${position.x},${position.y}`)).size).toBe(3);
  });

  it("tolerates duplicate seeds, self-relations, repeated and unknown relations", () => {
    const relaxation = createDragRelaxation(
      [...seeds, { id: "root", x: 900, y: 900 }],
      [...relations, relations[0], { source: "a", target: "a" }, { source: "missing", target: "root" }],
    );
    expect(relaxation.positions().get("root")).toEqual({ x: 0, y: 0 });
    expect(relaxation.positions().size).toBe(5);
    tickTimes(relaxation, 3, new Set(["root", "a", "missing"]));
    for (const position of relaxation.positions().values()) {
      expect(Number.isFinite(position.x) && Number.isFinite(position.y)).toBe(true);
    }
  });

  it.each([{ input: [] }, { input: [{ id: "only", x: 30, y: 40 }] }])("keeps empty and single-body scopes finite", ({ input }) => {
    const relaxation = createDragRelaxation(input, []);
    tickTimes(relaxation, 3, new Set(["only", "missing"]));
    tickTimes(relaxation, 3);
    expect(relaxation.positions().size).toBe(input.length);
    for (const position of relaxation.positions().values()) {
      expect(Number.isFinite(position.x) && Number.isFinite(position.y)).toBe(true);
    }
  });

  it("caps a tick at 392,448 pair evaluations however many ids or iterations it is given", () => {
    const fixture = hubFixture(5_000);
    const work: DragRelaxationWork = { pairEvaluations: 0 };
    const relaxation = createDragRelaxation(fixture.seeds, fixture.relations, work);
    relaxation.pin("hub", 10, 10);
    relaxation.tick(10, new Set(fixture.seeds.map(seed => seed.id)));
    // 3 iterations · 512 · 511 / 2: the most one drag frame may spend.
    expect(work.pairEvaluations).toBeLessThanOrEqual(392_448);
    expect(work.pairEvaluations).toBeGreaterThan(0);
    work.pairEvaluations = 0;
    relaxation.tick(10);
    expect(work.pairEvaluations).toBeLessThanOrEqual(392_448);
  });

  it("relaxes the first bodies of an over-cap set, the pin always among them, and leaves the rest", () => {
    const fixture = hubFixture(MAX_RELAXED_BODIES + 100);
    const relaxation = createDragRelaxation(fixture.seeds, fixture.relations);
    const before = relaxation.positions();
    const lastId = `spoke:${MAX_RELAXED_BODIES + 99}`;
    relaxation.pin(lastId, 2_000, 0);
    const scope = new Set(fixture.seeds.map(seed => seed.id));
    relaxation.tick(1, scope);
    const after = relaxation.positions();
    // The pin takes the first place, so the scope's last 101 ids stay where they were.
    expect(after.get(lastId)).toEqual({ x: 2_000, y: 0 });
    expect(after.get(`spoke:${MAX_RELAXED_BODIES - 1}`)).toEqual(before.get(`spoke:${MAX_RELAXED_BODIES - 1}`));
    expect(after.get(`spoke:${MAX_RELAXED_BODIES - 2}`)).not.toEqual(before.get(`spoke:${MAX_RELAXED_BODIES - 2}`));
  });
});
