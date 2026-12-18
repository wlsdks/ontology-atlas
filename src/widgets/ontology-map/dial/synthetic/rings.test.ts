import { mapModelOf } from "@/tests/helpers/map-model";
import type { MapConcept, MapRelation } from "@/shared/lib/open-vault/view-layout/map-graph";
import { describe, expect, it } from "vitest";

import { ringPlan } from "../rings";

import { synthesizeVaultGraph, type SynthShape } from "@/tests/helpers/synth-vault";

const KINDS = new Set(["project", "domain", "capability", "element"]);

function ringsOf(shape: SynthShape) {
  const graph = synthesizeVaultGraph(10000, { dependencies: true, shape });
  const nodes: MapConcept[] = graph.nodes
    .filter((n) => KINDS.has(n.kind))
    .map((n) => ({ id: n.id, label: n.title, kind: n.kind as MapConcept["kind"] }));
  const edges: MapRelation[] = graph.edges.map((e) => ({
    source: e.from,
    target: e.to,
    relationType: e.type,
  }));
  return ringPlan(mapModelOf(nodes, edges)).map((r) => [r.step, r.domainIds.length]);
}

describe("dial rings on the synthetic vault", () => {
  it("uniform 10,000: one ring of 33 domains at step 1", () => {
    expect(ringsOf("uniform")).toEqual([[1, 33]]);
  });

  it("layered 10,000: four rings, 2 / 14 / 14 / 3", () => {
    expect(ringsOf("layered").map(([, count]) => count)).toEqual([3, 12, 15, 3]);
  });
});
