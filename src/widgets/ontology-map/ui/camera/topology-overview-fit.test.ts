import { describe, expect, it } from "vitest";

import type { OntologyMapTokens } from "../../tokens/read-map-tokens";
import { overviewBoundsFor } from "./topology-overview-fit";
import { computeSpineBounds } from "../world/framing/world-bounds";
import { type TopologyWorld, type WorldNode } from "../world/topology-world";

const tokens = {
  radiusProject: 20,
  radiusDomain: 14,
  radiusCapability: 8,
  radiusElement: 5,
} as unknown as OntologyMapTokens;

function node(partial: Partial<WorldNode> & Pick<WorldNode, "id" | "kind" | "x" | "y">): WorldNode {
  return {
    label: partial.id,
    parentId: null,
    isHub: false,
    fresh: false,
    stale: false,
    count: 0,
    magnitudeScale: 1,
    homeX: partial.x,
    homeY: partial.y,
    ...partial,
  };
}

describe("overview frames — a map about one concept", () => {
  const nodes = [node({ id: "d", kind: "domain", x: 0, y: 0 }), node({ id: "asked", kind: "capability", x: 300, y: 10, parentId: "d" })];
  const world = { nodes, nodeById: new Map(nodes.map((each) => [each.id, each] as const)), bounds: { minX: -300, minY: -200, maxX: 300, maxY: 220 } } as unknown as TopologyWorld;
  const framed = (around: string) => overviewBoundsFor({ around }, world, tokens, new Set(), null);

  it("gives a concept at the edge room on that side, and leaves the axis it is in the middle of alone", () => {
    const { minX, maxX, minY, maxY } = framed("asked");
    expect((300 - minX) / (maxX - minX)).toBeCloseTo(0.6);
    expect([minX, minY, maxY]).toEqual([-300, -200, 220]);
  });

  it("frames every concept where the one it is about is not drawn", () => {
    expect(framed("gone")).toEqual(world.bounds);
  });
});

describe("overview frames — a folded hub", () => {
  const p = node({ id: "p", kind: "project", x: 0, y: 0 });
  const left = node({ id: "dl", kind: "domain", x: -250, y: 0, parentId: "p" });
  const right = node({ id: "dr", kind: "domain", x: 250, y: 0, parentId: "p" });
  const caps = Array.from({ length: 13 }, (_, i) =>
    node({ id: `c${i}`, kind: "capability", x: -395, y: -60 + i * 10, parentId: "dl", isHub: i === 0 }));
    const nodes = [p, left, right, ...caps];
    const world = {
        nodes,
        nodeById: new Map(nodes.map((n) => [n.id, n] as const)),
        childrenByParent: new Map([["p", ["dl", "dr"]], ["dl", caps.map((c) => c.id)]]),
        spineBounds: computeSpineBounds(nodes, tokens),
        bounds: { minX: -403, minY: -68, maxX: 264, maxY: 68 },
    } as unknown as TopologyWorld;
    it("leaves a folded hub out of the frame and frames it once its parent is expanded", () => {
        expect(overviewBoundsFor("spine", world, tokens, new Set(), null).minX).toBeGreaterThan(-403);
        expect(overviewBoundsFor("spine", world, tokens, new Set(["dl"]), null).minX).toBe(-403);
    });
});

describe("overview frames — the dial", () => {
  const scene = { clusters: [{ chip: { x: 0, y: 400 }, footprint: 100 }], orphans: { ids: [] }, extent: { minX: -300, minY: -200, maxX: 520, maxY: 500 } };
  const world = { nodes: [], bounds: { minX: -900, minY: -900, maxX: 900, maxY: 900 }, dial: { scene } } as unknown as TopologyWorld;
  it("frames what the dial sets out instead of the world round it", () => {
    expect(overviewBoundsFor("spine", world, tokens, new Set(), null)).toEqual(scene.extent);
  });
  it("keeps the full fit on the world", () => {
    expect(overviewBoundsFor("full", world, tokens, new Set(), null)).toEqual(world.bounds);
  });
});
