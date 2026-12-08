import { describe, expect, it } from "vitest";

import { layoutRadialTree, RADIAL_RING_RADII } from "./radial-layout";

const angleOf = (point: { x: number; y: number }) => Math.atan2(point.y, point.x);

describe("layoutRadialTree", () => {
  it("puts the root at the centre and each depth on its own ring", () => {
    const points = layoutRadialTree([-1, 0, 0, 1, 1, 3], 0);
    expect(points[0]).toMatchObject({ x: 0, y: 0, depth: 0 });
    for (const [index, depth] of [[1, 1], [2, 1], [3, 2], [4, 2], [5, 3]] as const) {
      const point = points[index]!;
      expect(point.depth).toBe(depth);
      expect(Math.hypot(point.x, point.y)).toBeCloseTo(RADIAL_RING_RADII[depth]);
    }
  });

  it("gives each branch an arc by its leaves, so a child sits inside its parent's arc", () => {
    // Branch 1 holds three leaves, branch 2 one: branch 1 spans three quarters of the turn.
    const parents = [-1, 0, 0, 1, 1, 1, 2];
    const points = layoutRadialTree(parents, 0);
    const branchOne = [3, 4, 5].map((index) => angleOf(points[index]!));
    const spread = Math.max(...branchOne) - Math.min(...branchOne);
    expect(spread).toBeCloseTo((Math.PI * 2 * 3) / 4 - (Math.PI * 2) / 4, 5);
    expect(angleOf(points[1]!)).toBeCloseTo(angleOf(points[4]!), 5);
    expect(angleOf(points[2]!)).toBeCloseTo(angleOf(points[6]!), 5);
  });

  it("with no root, the parentless nodes form the first ring around an empty centre", () => {
    const points = layoutRadialTree([-1, -1, 0], -1);
    expect(points[0]!.depth).toBe(1);
    expect(points[1]!.depth).toBe(1);
    expect(points[2]!.depth).toBe(2);
    expect(Math.hypot(points[0]!.x, points[0]!.y)).toBeCloseTo(RADIAL_RING_RADII[1]);
  });

  it("leaves a node on a parent cycle unplaced instead of looping", () => {
    const points = layoutRadialTree([-1, 2, 1], 0);
    expect(points[0]).not.toBeNull();
    expect(points[1]).toBeNull();
    expect(points[2]).toBeNull();
  });

  it("keeps every point of a chain deeper than three rings apart from its parent", () => {
    const parents = Array.from({ length: 7 }, (_, index) => index - 1);
    const points = layoutRadialTree(parents, 0);
    for (let index = 1; index < parents.length; index += 1) {
      const point = points[index]!;
      const parent = points[parents[index]]!;
      expect(Math.hypot(point.x - parent.x, point.y - parent.y), `node ${index}`).toBeGreaterThan(0.05);
    }
  });

  it("stays inside the unit disc for a deep chain", () => {
    const parents = Array.from({ length: 8 }, (_, index) => index - 1);
    for (const point of layoutRadialTree(parents, 0)) expect(Math.hypot(point!.x, point!.y)).toBeLessThanOrEqual(1 + 1e-9);
  });
});
