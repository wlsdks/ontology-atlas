import { describe, expect, it } from "vitest";
import type { Box } from "../../../dial/dial-shapes";
import type { LensDisc } from "./rank-tag";
import { planVisitTags } from "./visit-tags";

const FREE: Box = { minX: 0, minY: 0, maxX: 800, maxY: 600 };
const disc = (id: string, x: number, y: number): LensDisc => ({ id, x, y, r: 10 });
const plan = (stepsById: Record<string, number[]>, marks: LensDisc[], more: { labels?: (Box & { nodeId: string })[]; obstacles?: Box[]; newestId?: string } = {}) =>
  planVisitTags({
    stepsById: new Map(Object.entries(stepsById)), newestId: more.newestId ?? null, marks, free: FREE,
    obstacles: more.obstacles, occupied: { labels: more.labels ?? [], discs: marks },
  });
const centre = ({ box }: { box: Box }) => ({ x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 });

describe("the numbers of the walk on the map", () => {
  it("numbers each walked concept once, by its latest visit, and marks the last one", () => {
    const tags = plan({ cart: [1, 3], pay: [2] }, [disc("cart", 200, 200), disc("pay", 500, 200), disc("other", 350, 400)], { newestId: "cart" });
    expect(tags.map(({ id, step, isNewest }) => ({ id, step, isNewest }))).toEqual([
      { id: "cart", step: 3, isNewest: true },
      { id: "pay", step: 2, isNewest: false },
    ]);
  });

  it("stands above its concept, else left, below, then right, clear of the name", () => {
    const sides: Record<string, Box & { nodeId: string }> = {
      above: { nodeId: "cart", minX: 180, maxX: 220, minY: 160, maxY: 188 },
      left: { nodeId: "cart", minX: 150, maxX: 188, minY: 190, maxY: 210 },
      below: { nodeId: "cart", minX: 180, maxX: 220, minY: 212, maxY: 240 },
    };
    const sideWith = (...names: string[]) => {
      const { x, y } = centre(plan({ cart: [1] }, [disc("cart", 200, 200)], { obstacles: names.map((name) => sides[name]!) })[0]!);
      return y < 200 ? "above" : x < 200 ? "left" : y > 200 ? "below" : "right";
    };
    expect([sideWith(), sideWith("above"), sideWith("above", "left"), sideWith("above", "left", "below")]).toEqual(["above", "left", "below", "right"]);
    expect(centre(plan({ cart: [1] }, [disc("cart", 200, 200)], { labels: [sides.above!] })[0]!).x).toBeLessThan(200);
  });

  it("leaves out a concept that lies under a panel", () => {
    expect(plan({ cart: [1] }, [disc("cart", 200, 200)], { obstacles: [{ minX: 0, minY: 0, maxX: 300, maxY: 600 }] })).toEqual([]);
  });
});
