import { describe, expect, it } from "vitest";
import type {
  KnowledgeGraphEdge,
  KnowledgeGraphNode,
} from "@/entities/knowledge-graph";
import { buildOntologyMapGraph } from "./map-adapter";

function node(extra: Partial<KnowledgeGraphNode> = {}): KnowledgeGraphNode {
  return {
    id: "domain:auth",
    title: "Auth",
    kind: "domain",
    projectIds: ["ontology-atlas"],
    evidenceIds: [],
    lastApprovedAt: new Date("2026-01-01T00:00:00Z"),
    lastApprovedBy: "stark",
    ...extra,
  };
}

function edge(extra: Partial<KnowledgeGraphEdge> = {}): KnowledgeGraphEdge {
  return {
    id: "e:1",
    from: "project:ontology-atlas",
    to: "domain:auth",
    type: "contains",
    projectIds: [],
    evidenceIds: [],
    lastApprovedAt: new Date("2026-01-01T00:00:00Z"),
    lastApprovedBy: "stark",
    ...extra,
  };
}

describe("buildOntologyMapGraph — regression: OntologyMap must not be mounted with empty nodes/edges", () => {
  it("maps ontology insight nodes into OntologyMapNode", () => {
    const nodes = [
      node({ id: "project:ontology-atlas", kind: "project", title: "ontology-atlas" }),
      node({ id: "domain:auth", kind: "domain", title: "Auth" }),
      node({ id: "document:readme", kind: "document", title: "README" }),
      node({ id: "vault-readme:readme", kind: "vault-readme", title: "Vault guide" }),
    ];
    const edges = [edge()];

    const graph = buildOntologyMapGraph(nodes, edges);

    expect(graph.nodes).toHaveLength(2); // document/reader kinds excluded from the topology canvas
    expect(graph.nodes.map((n) => n.id).sort()).toEqual([
      "domain:auth",
      "project:ontology-atlas",
    ]);
    expect(graph.edges).toHaveLength(1);
    expect(graph.edges[0]).toMatchObject({
      source: "project:ontology-atlas",
      target: "domain:auth",
      kind: "contains",
    });
  });

  it("canvas label uses node.display when present and the title otherwise", () => {
    const nodes = [
      node({
        id: "capability:cli-developer-entry",
        kind: "capability",
        title: "CLI Developer Entry (52 commands — vault + MCP verify + ...)",
        display: "CLI Developer Entry",
      }),
      node({ id: "domain:auth", kind: "domain", title: "Auth" }),
    ];
    const graph = buildOntologyMapGraph(nodes, []);
    const shortened = graph.nodes.find((n) => n.id === "capability:cli-developer-entry");
    const plain = graph.nodes.find((n) => n.id === "domain:auth");
    expect(shortened?.label).toBe("CLI Developer Entry");
    expect(plain?.label).toBe("Auth");
  });

  it("drops edges whose endpoint was excluded (e.g. a document) so the world builder never sees dangling refs", () => {
    const nodes = [
      node({ id: "project:ontology-atlas", kind: "project" }),
      node({ id: "document:readme", kind: "document" }),
    ];
    const edges = [
      edge({ from: "project:ontology-atlas", to: "document:readme", type: "describes" }),
    ];

    const graph = buildOntologyMapGraph(nodes, edges);

    expect(graph.nodes).toHaveLength(1);
    expect(graph.edges).toHaveLength(0);
  });

  it("computes fullDegree from included edges only (both directions)", () => {
    const nodes = [
      node({ id: "a", kind: "project" }),
      node({ id: "b", kind: "domain" }),
      node({ id: "c", kind: "domain" }),
    ];
    const edges = [
      edge({ id: "e1", from: "a", to: "b", type: "contains" }),
      edge({ id: "e2", from: "a", to: "c", type: "contains" }),
    ];

    const graph = buildOntologyMapGraph(nodes, edges);
    const degreeById = new Map(graph.nodes.map((n) => [n.id, n.fullDegree]));

    expect(degreeById.get("a")).toBe(2);
    expect(degreeById.get("b")).toBe(1);
    expect(degreeById.get("c")).toBe(1);
  });

  it("engraves on domains and projects what Rust counted, and nothing until it has", () => {
    const nodes = [
      node({ id: "proj", kind: "project" }),
      node({ id: "dom", kind: "domain" }),
      node({ id: "cap", kind: "capability" }),
      node({ id: "el", kind: "element" }),
    ];
    const edges = [
      edge({ id: "e1", from: "proj", to: "dom", type: "contains" }),
      edge({ id: "e2", from: "dom", to: "cap", type: "contains" }),
      edge({ id: "e3", from: "cap", to: "el", type: "contains" }),
    ];
    const held = { domainCount: 0, capabilityCount: 1, elementCount: 1, total: 2 };
    const counts = (census: Map<string, typeof held> | null) =>
      Object.fromEntries(buildOntologyMapGraph(nodes, edges, { census }).nodes.map((n) => [n.id, n.descendantCount]));

    expect(counts(new Map([["proj", held], ["dom", held]]))).toEqual({ proj: 2, dom: 2, cap: 1, el: 0 });
    expect(counts(null)).toEqual({ proj: 0, dom: 0, cap: 1, el: 0 });
  });

  // The map has a single amber-ring hub, not every node past a fan-in threshold.
  it("marks isHub true for only the single highest fan-in node in the whole graph", () => {
    const nodes = [
      node({ id: "core", kind: "capability" }),
      node({ id: "second", kind: "capability" }),
      node({ id: "d1", kind: "domain" }),
      node({ id: "d2", kind: "domain" }),
      node({ id: "d3", kind: "domain" }),
      node({ id: "d4", kind: "domain" }),
      node({ id: "d5", kind: "domain" }),
    ];
    const edges = [
      ...["d1", "d2", "d3", "d4"].map((from, i) => edge({ id: `e${i}`, from, to: "core", type: "depends_on" })),
      ...["d1", "d2", "d5"].map((from, i) => edge({ id: `f${i}`, from, to: "second", type: "depends_on" })),
    ];

    const graph = buildOntologyMapGraph(nodes, edges);
    const hubs = graph.nodes.filter((n) => n.isHub).map((n) => n.id);

    expect(hubs).toEqual(["core"]); // 4 incoming, vs "second"'s 3 — single top node only
  });

  it("marks no node isHub when the graph has no edges at all", () => {
    const nodes = [node({ id: "a", kind: "project" }), node({ id: "b", kind: "domain" })];

    const graph = buildOntologyMapGraph(nodes, []);

    expect(graph.nodes.every((n) => !n.isHub)).toBe(true);
  });

  it("breaks a fan-in tie deterministically by slug (ascending)", () => {
    const nodes = [
      node({ id: "zeta", kind: "capability" }),
      node({ id: "alpha", kind: "capability" }),
      node({ id: "d1", kind: "domain" }),
    ];
    const edges = [
      edge({ id: "e0", from: "d1", to: "zeta", type: "depends_on" }),
      edge({ id: "e1", from: "d1", to: "alpha", type: "depends_on" }),
    ];

    const graph = buildOntologyMapGraph(nodes, edges);
    const hubs = graph.nodes.filter((n) => n.isHub).map((n) => n.id);

    expect(hubs).toEqual(["alpha"]);
  });

  it("marks recentlyUpdated true only for slugs present in the changedSlugs set", () => {
    const nodes = [
      node({ id: "a", kind: "project" }),
      node({ id: "b", kind: "domain" }),
    ];

    const graph = buildOntologyMapGraph(nodes, [], { changedSlugs: new Set(["a"]) });
    const byId = new Map(graph.nodes.map((n) => [n.id, n.recentlyUpdated]));

    expect(byId.get("a")).toBe(true);
    expect(byId.get("b")).toBe(false);
  });

  it("maps relationQuality to strong/weak/null and evidenceCount from the edge's evidenceIds", () => {
    const nodes = [node({ id: "a", kind: "project" }), node({ id: "b", kind: "domain" })];
    const edges = [
      edge({
        id: "e1",
        from: "a",
        to: "b",
        type: "contains",
        evidenceIds: ["ev1"],
      }),
      edge({ id: "e2", from: "a", to: "b", type: "related_to", evidenceIds: ["ev1", "ev2"] }),
      edge({ id: "e3", from: "a", to: "b", type: "contains" }),
    ];

    const graph = buildOntologyMapGraph(nodes, edges);

    expect(graph.edges.map(({ relationQuality, evidenceCount }) => [relationQuality, evidenceCount])).toEqual([
      ["strong", 1],
      ["weak", 2],
      [null, 0],
    ]);
  });
});
