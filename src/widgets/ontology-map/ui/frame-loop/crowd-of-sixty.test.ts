import { describe, expect, it } from "vitest";

import type { OntologyMapTokens } from "../../tokens/read-map-tokens";
import type { OntologyMapEdge, OntologyMapNode } from "../OntologyMap";
import { radiusForKind } from "../world/geometry/node-radius";
import { buildTopologyWorld } from "../world/drained-world.fixture";
import { createClusterFrameStage } from "./topology-cluster-frame-stage";

/** The map's own radii and rings, as `app/styles/base-map-tokens.css` sets them. */
const tokens = {
  radiusProject: 30, radiusDomain: 17, radiusCapability: 11, radiusElement: 7, radiusMagnitudeK: 0.45,
  layoutRingDomain: 250, layoutRingCapability: 145, layoutRingElement: 90,
  edgeBowContains: 70, edgeBowDepends: 92, edgeBlendContains: 0.46, starCount: 2, rippleStaggerMs: 12, rippleStaggerMaxMs: 180,
} as unknown as OntologyMapTokens;

const node = (id: string, kind: OntologyMapNode["kind"]): OntologyMapNode => ({
  id, kind, label: id, size: 1, x: 0, y: 0, isHub: false, ownerKey: null, recentlyUpdated: false, fullDegree: 0, descendantCount: 0,
});
const contains = (source: string, target: string): OntologyMapEdge => ({
  source, target, relationType: "contains", relationQuality: null, evidenceCount: 0, kind: "contains", declaredBySlug: null,
});

/** A domain over 60 capabilities, each holding as many elements as `heldBy` says. */
function crowdedDomain(heldBy: (child: number) => number) {
  const nodes = [node("p", "project"), node("d", "domain")];
  const edges = [contains("p", "d")];
  for (let c = 0; c < 60; c += 1) {
    nodes.push(node(`c${c}`, "capability"));
    edges.push(contains("d", `c${c}`));
    for (let e = 0; e < heldBy(c); e += 1) {
      nodes.push(node(`c${c}e${e}`, "element"));
      edges.push(contains(`c${c}`, `c${c}e${e}`));
    }
  }
  return buildTopologyWorld(nodes, edges, tokens);
}

describe("a domain with 60 children, opened press by press", () => {
  it.each([
    ["holding nothing", () => 0],
    ["holding up to 12 each", (child: number) => (child * 5) % 13],
    ["holding 100 each, drawn at their largest", () => 100],
  ])("draws no two of them over each other, %s", (_, heldBy) => {
    const world = crowdedDomain(heldBy);
    const presses = new Map<string, number>();
    const stage = createClusterFrameStage({
      expandedParentsRef: { current: new Set(["d"]) }, overviewFitRef: { current: "spine" }, realmExpandChainRef: { current: null },
      realmDataRef: { current: null }, focusedSlugRef: { current: null }, egoRevealBatchesRef: { current: 1 },
      clusterRevealBatchesRef: { current: presses }, previousBatchVisibleRef: { current: new Set() },
      batchAppearRef: { current: new Map() }, batchAppearStartRef: { current: new Map() },
    });
    for (const [press, shown] of [[1, 24], [2, 48], [3, 60]] as const) {
      presses.set("d", press);
      const { frameClusteredIds } = stage(press * 1000, tokens, world);
      const children = world.nodes.filter(({ id, parentId }) => parentId === "d" && !frameClusteredIds.has(id));
      expect(children).toHaveLength(shown);
      const drawnRadius = (child: (typeof children)[number]) => radiusForKind(child.kind, tokens) * child.magnitudeScale;
      children.forEach((a, at) => {
        for (const b of children.slice(at + 1)) {
          expect(Math.hypot(a.x - b.x, a.y - b.y), `${a.id} on ${b.id} after press ${press}`).toBeGreaterThan(drawnRadius(a) + drawnRadius(b));
        }
      });
    }
  });
});
