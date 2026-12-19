import { describe, expect, it } from "vitest";

import {
  computeVisibleBounds,
  computeVisibleWardingRadius,
  extractRealmSubtree,
  WARDING_VISIBLE_MARGIN_RATIO,
  WARDING_VISIBLE_MIN_MARGIN,
} from "./realm";


/**
 * childrenByParent fixture: capability `c` as root with elements e1/e2 beneath
 * it and grandchild g1 under e1. Sibling domain d2 is outside the subtree.
 *   c ─ e1 ─ g1
 *     └ e2
 *   d2 (outside)
 */
function fixtureChildren(): Map<string, string[]> {
  return new Map<string, string[]>([
    ["c", ["e1", "e2"]],
    ["e1", ["g1"]],
    ["d2", ["x1"]],
  ]);
}

describe("extractRealmSubtree", () => {
  it("collects the transitive containment closure with depths from the root", () => {
    const sub = extractRealmSubtree("c", fixtureChildren());
    expect([...sub.memberIds].sort()).toEqual(["c", "e1", "e2", "g1"]);
    expect(sub.depthById.get("c")).toBe(0);
    expect(sub.depthById.get("e1")).toBe(1);
    expect(sub.depthById.get("e2")).toBe(1);
    expect(sub.depthById.get("g1")).toBe(2);
    expect(sub.parentById.get("g1")).toBe("e1");
    expect(sub.parentById.has("c")).toBe(false);
  });

  it("excludes sibling subtrees outside the root", () => {
    const sub = extractRealmSubtree("c", fixtureChildren());
    expect(sub.memberIds.has("d2")).toBe(false);
    expect(sub.memberIds.has("x1")).toBe(false);
  });

  it("terminates on cycles (revisit guard)", () => {
    const cyclic = new Map<string, string[]>([
      ["a", ["b"]],
      ["b", ["a", "c"]],
    ]);
    const sub = extractRealmSubtree("a", cyclic);
    expect([...sub.memberIds].sort()).toEqual(["a", "b", "c"]);
    expect(sub.depthById.get("a")).toBe(0);
    expect(sub.depthById.get("b")).toBe(1);
    expect(sub.depthById.get("c")).toBe(2);
  });

  it("is a singleton when the root has no children", () => {
    const sub = extractRealmSubtree("leaf", new Map());
    expect([...sub.memberIds]).toEqual(["leaf"]);
    expect(sub.depthById.get("leaf")).toBe(0);
  });
});

describe("computeVisibleWardingRadius", () => {
  it("is the farthest reach plus a content-proportional margin", () => {
    // outer 200: margin = max(40, 200*0.1) = 40.
    expect(computeVisibleWardingRadius([50, 120, 200])).toBe(200 + Math.max(WARDING_VISIBLE_MIN_MARGIN, 200 * WARDING_VISIBLE_MARGIN_RATIO));
    expect(computeVisibleWardingRadius([50, 120, 200])).toBe(240);
    // outer 800: margin = max(40, 80) = 80.
    expect(computeVisibleWardingRadius([800])).toBe(800 + 800 * WARDING_VISIBLE_MARGIN_RATIO);
  });

  it("shrinks the radius when the visible set shrinks (folded)", () => {
    const full = computeVisibleWardingRadius([100, 400, 900]);
    const folded = computeVisibleWardingRadius([100, 400]);
    expect(folded).toBeLessThan(full);
  });

  it("keeps only the minimum margin without visible members (root only)", () => {
    expect(computeVisibleWardingRadius([])).toBe(WARDING_VISIBLE_MIN_MARGIN);
  });
});

describe("computeVisibleBounds", () => {
  const fallback = { minX: -1, minY: -1, maxX: 1, maxY: 1 };
  it("is the point set bbox plus margin", () => {
    const b = computeVisibleBounds([{ x: -10, y: 20 }, { x: 30, y: -5 }], 4, fallback);
    expect(b).toEqual({ minX: -14, minY: -9, maxX: 34, maxY: 24 });
  });
  it("returns the fallback unchanged without points", () => {
    expect(computeVisibleBounds([], 4, fallback)).toBe(fallback);
  });
});
