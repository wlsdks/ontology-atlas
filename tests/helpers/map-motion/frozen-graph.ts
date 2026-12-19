import type { KnowledgeGraphEdge, KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { buildOntologyMapGraph } from "@/views/home/lib/map-canvas/map-adapter";

import frozenVault from "../../fixtures/map-vault/dogfood-graph.json";
import { synthesizeVaultGraph } from "../synth-vault";
import { busyHubGraph, smallCloudGraph } from "./busy-hubs";

/** The repository's own vault as the app read it, frozen in fixtures, as the page hands it to a map. */
export const FROZEN_GRAPH = buildOntologyMapGraph(
  frozenVault.nodes as unknown as KnowledgeGraphNode[],
  frozenVault.edges.map((e) => ({ ...e, id: `${e.from}--${e.type}-->|${e.to}`, evidenceIds: [], lastApprovedBy: "" })) as unknown as KnowledgeGraphEdge[],
);

/** A made-up vault of `concepts` concepts that depend on one another, as the page hands it to a map. */
export function synthesizedGraph(concepts: number): typeof FROZEN_GRAPH {
  const { nodes, edges } = synthesizeVaultGraph(concepts, { dependencies: true });
  return buildOntologyMapGraph(nodes, edges);
}

/** The vault of busy hubs (`busy-hubs.ts`), as the page hands it to a map. */
export function busyHubMapGraph(elementNeeds = false): typeof FROZEN_GRAPH {
  const { nodes, edges } = busyHubGraph(elementNeeds);
  return buildOntologyMapGraph(nodes, edges);
}

/** The small cloud (`busy-hubs.ts`), as the page hands it to a map. */
export function smallCloudMapGraph(): typeof FROZEN_GRAPH {
  const { nodes, edges } = smallCloudGraph();
  return buildOntologyMapGraph(nodes, edges);
}
