import { describe, expect, it } from "vitest";

import type { FolderMirror } from "@/entities/vault-session/model/held-folder/folder-mirror";
import { isContainmentRelation, isMapConcept } from "@/entities/knowledge-graph";
import { derivationToInsight } from "@/features/vault-ontology/model/use-ontology-insight";
import { frozenVaultDerivation } from "@/tests/fixtures/map-vault/frozen-vault";

import { flatDialInput, flatMapTokens, layoutProgramSource } from "../../../../../../tests/helpers/flat-world-inputs";
import { followVaultEdits } from "../../../../../../tests/helpers/vault-edit-sequence";
import type { OntologyMapEdge, OntologyMapNode } from "../../OntologyMap";
import { buildTopologyWorld, layOutTopologyWorld } from "../drained-world.fixture";
import type { TopologyWorld } from "../topology-world";
import { applyWorldPatch, carryNames, planWorldPatch } from "./patch-world";

interface MapGraph { nodes: OntologyMapNode[]; edges: OntologyMapEdge[] }

const DUSTY_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const FRESH_AGE_MS = 24 * 60 * 60 * 1000;

const mapNode = (node: Partial<OntologyMapNode> & Pick<OntologyMapNode, "id" | "kind" | "label">): OntologyMapNode => ({
  size: 1, x: 0, y: 0, isHub: false, ownerKey: null, recentlyUpdated: false, stale: false, fullDegree: 0, descendantCount: 0, ...node,
});

/** What the map is handed for one folder, every record made anew. */
function graphOf({ manifest, ontology }: FolderMirror, nowMs: number): MapGraph {
  const insight = derivationToInsight(ontology, "en");
  const savedAt = new Map(manifest.docs.map((doc) => [doc.slug, Date.parse(doc.updatedAt ?? "")] as const));
  const concepts = insight.nodes.filter(isMapConcept);
  const ids = new Set(concepts.map((node) => node.id));
  const nodes = concepts.map((node) => {
    const age = nowMs - (savedAt.get(node.evidenceIds[0] ?? "") ?? nowMs);
    return mapNode({ id: node.id, kind: node.kind as OntologyMapNode["kind"], label: node.display ?? node.title, createdBy: node.createdBy, recentlyUpdated: age < FRESH_AGE_MS, stale: age > DUSTY_AGE_MS });
  });
  const edges = insight.edges.filter((edge) => ids.has(edge.from) && ids.has(edge.to) && edge.from !== edge.to).map((edge): OntologyMapEdge => ({
    id: edge.id, source: edge.from, target: edge.to, relationType: edge.type, relationQuality: null, evidenceCount: edge.evidenceIds.length,
    kind: isContainmentRelation(edge.type) ? "contains" : "depends", declaredBySlug: edge.evidenceIds[0] ?? null,
  }));
  return { nodes, edges };
}

const build = ({ nodes, edges }: MapGraph) => layOutTopologyWorld(nodes, edges, flatMapTokens, "disc", flatDialInput(null), null, layoutProgramSource);

/** Everything a world holds, its dial model and places included, without the closures its labels carry. */
function contentOf(world: TopologyWorld) {
  const { dial, ...rest } = world;
  return { ...rest, model: dial?.model, positions: dial?.scene.positions, title: dial?.scene.graph, pad: dial?.overviewPadPx };
}

describe("a patched world", () => {
  it.each([1, 2, 3])("equals the world built from the same graph, through random edit sequence %i", async (seed) => {
    const seen = { patched: 0, renamed: 0, flagged: 0, whole: 0 };
    let drawn: MapGraph | null = null;
    let world: TopologyWorld | null = null;
    await followVaultEdits({ seed, files: 40, steps: 120 }, async ({ mirror, nowMs }) => {
      const next = graphOf(mirror, nowMs);
      const patch = world && drawn ? planWorldPatch(world, drawn, next) : null;
      if (world && patch) {
        applyWorldPatch(world, next, patch);
        expect(contentOf(world)).toEqual(contentOf(await build(next)));
        seen.patched += 1;
        if (patch.renamed) seen.renamed += 1;
        if (patch.nodes.length > 0) seen.flagged += 1;
      } else {
        world = await build(next);
        seen.whole += 1;
      }
      drawn = next;
    });
    expect(Math.min(seen.patched, seen.renamed, seen.flagged, seen.whole), JSON.stringify(seen)).toBeGreaterThan(0);
  });

  const derived = frozenVaultDerivation();
  const folder = (): MapGraph => {
    const nodes = derived.nodes.filter((n) => ["project", "domain", "capability", "element"].includes(n.kind)).map((n) => mapNode({ id: n.id, kind: n.kind as OntologyMapNode["kind"], label: n.title ?? n.id }));
    const ids = new Set(nodes.map((n) => n.id));
    const edges = derived.edges.filter((e) => ids.has(e.from) && ids.has(e.to)).map((e): OntologyMapEdge => ({
      id: e.id, source: e.from, target: e.to, relationType: e.type, relationQuality: null, evidenceCount: 1, kind: isContainmentRelation(e.type) ? "contains" : "depends", declaredBySlug: null,
    }));
    return { nodes, edges };
  };
  /** `graph` with the first concept of `kind` changed. */
  const changed = (graph: MapGraph, kind: OntologyMapNode["kind"], change: Partial<OntologyMapNode>): MapGraph => {
    const at = graph.nodes.findIndex((node) => node.kind === kind);
    return { ...graph, nodes: graph.nodes.map((node, i) => (i === at ? { ...node, ...change } : node)) };
  };

  it("is refused for whatever the layout reads: a title block, a place in the tree, a relation", async () => {
    const graph = folder();
    const world = await build(graph);
    const refused: Record<string, MapGraph> = {
      "a domain's name": changed(graph, "domain", { label: "Another name" }),
      "the project's name": changed(graph, "project", { label: "Another name" }),
      "the hub": changed(graph, "capability", { isHub: true }),
      "a concept added": { ...graph, nodes: [...graph.nodes, mapNode({ id: "new", kind: "element", label: "New" })] },
      "a concept removed": { ...graph, nodes: graph.nodes.slice(1) },
      "the order": { ...graph, nodes: [graph.nodes[1]!, graph.nodes[0]!, ...graph.nodes.slice(2)] },
      "a relation removed": { ...graph, edges: graph.edges.slice(1) },
      "a relation repointed": { ...graph, edges: graph.edges.map((edge, i) => (i === 0 ? { ...edge, target: graph.edges[1]!.target, source: graph.edges[1]!.source } : edge)) },
      "a field this file does not know": { ...graph, nodes: graph.nodes.map((node, i) => (i === 0 ? { ...node, later: 1 } : node)) },
    };
    for (const [what, next] of Object.entries(refused)) expect.soft(planWorldPatch(world, graph, next), what).toBeNull();
    expect(planWorldPatch(world, graph, changed(graph, "capability", { label: "Another name" }))).toEqual({ nodes: [expect.any(Number)], edges: [], renamed: true });
  });

  it("takes a new count, which is drawn and never laid out", async () => {
    const graph = folder();
    const next = changed(graph, "domain", { descendantCount: 9 });
    const world = await build(graph);
    applyWorldPatch(world, next, planWorldPatch(world, graph, next)!);
    expect(contentOf(world)).toEqual(contentOf(await build(next)));
  });

  it("is refused a new name where the dial measures every name, and allowed a flag", () => {
    const graph = folder();
    const world = buildTopologyWorld(graph.nodes, graph.edges, flatMapTokens, "disc", flatDialInput(null));
    expect(planWorldPatch(world, graph, changed(graph, "capability", { label: "Another name" }))).toBeNull();
    expect(planWorldPatch(world, graph, changed(graph, "capability", { stale: true }))).not.toBeNull();
  });

  it("takes every new name while its next world waits, a title block's too, and moves nothing", async () => {
    const graph = folder();
    const world = await build(graph);
    const places = world.nodes.map((node) => [node.id, node.x, node.y]);
    const renamed = { domain: "Sales", project: "Shop", capability: "Refund" } as const;
    const next = Object.entries(renamed).reduce((g, [kind, label]) => changed(g, kind as OntologyMapNode["kind"], { label }), graph);
    const grown = [...next.nodes, mapNode({ id: "new", kind: "element", label: "New" })].reverse();
    const named = carryNames(world, null, graph.nodes, grown)!;
    expect(named).toEqual(next.nodes);
    expect(world.nodes.map((node) => node.label)).toEqual(next.nodes.map((node) => node.label));
    const model = world.dial!.model;
    expect(model.projectLabel).toBe("Shop");
    expect(model.domains.map((domain) => domain.label)).toContain("Sales");
    expect([...model.capabilityById.values()].map((capability) => capability.label)).toContain("Refund");
    expect(world.nodes.map((node) => [node.id, node.x, node.y])).toEqual(places);
    expect(carryNames(world, null, named, grown)).toBeNull();
  });
});
