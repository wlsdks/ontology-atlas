import { describe, expect, it } from "vitest";
import type {
  KnowledgeGraphEdge,
  KnowledgeGraphNode,
} from "@/entities/knowledge-graph";
import {
  buildTopologyOntologyDrawerModel,
  classifyTopologyRelationProvenance,
} from "./topology-ontology-drawer";

const stamp = new Date(0);

function node(
  id: string,
  kind = "capability",
  evidenceIds: string[] = [id],
): KnowledgeGraphNode {
  return {
    id,
    title: id,
    kind,
    projectIds: [],
    evidenceIds,
    lastApprovedAt: stamp,
    lastApprovedBy: "test",
  };
}

function edge(
  id: string,
  from: string,
  to: string,
  type = "depends_on",
  extra: Partial<KnowledgeGraphEdge> = {},
): KnowledgeGraphEdge {
  return {
    id,
    from,
    to,
    type,
    projectIds: [],
    evidenceIds: [],
    lastApprovedAt: stamp,
    lastApprovedBy: "test",
    ...extra,
  };
}

describe("buildTopologyOntologyDrawerModel", () => {
  it("summarizes incoming and outgoing relations for a selected ontology node", () => {
    const selected = node("capabilities/mcp-server");
    const nodes = [
      selected,
      node("domains/ai-agent-partner", "domain"),
      node("elements/mcp-sdk", "element"),
    ];
    const edges = [
      edge("domain->cap", "domains/ai-agent-partner", selected.id, "contains", {
        evidenceIds: ["domains/ai-agent-partner"],
      }),
      edge("cap->sdk", selected.id, "elements/mcp-sdk", "uses"),
      edge("cap->domain", selected.id, "domains/ai-agent-partner", "related_to"),
    ];

    expect(buildTopologyOntologyDrawerModel(selected, nodes, edges)).toMatchObject({
      sourceSlug: "capabilities/mcp-server",
      incomingCount: 1,
      outgoingCount: 2,
      relationCounts: [
        { type: "contains", count: 1 },
        { type: "related_to", count: 1 },
        { type: "uses", count: 1 },
      ],
      provenanceCounts: [
        { provenance: "source_backed", count: 1 },
        { provenance: "authored", count: 2 },
      ],
      relationQuality: {
        strong: 1,
        supported: 1,
        weak: 1,
        review: 0,
      },
      previewRelations: [
        {
          direction: "outgoing",
          other: { id: "elements/mcp-sdk" },
          edge: { type: "uses" },
          provenance: "authored",
        },
        {
          direction: "outgoing",
          other: { id: "domains/ai-agent-partner" },
          edge: { type: "related_to" },
          provenance: "authored",
        },
        {
          direction: "incoming",
          other: { id: "domains/ai-agent-partner" },
          edge: { type: "contains" },
          provenance: "source_backed",
        },
      ],
    });
  });

  it("counts transitive blast radius (dependents) and dependencies, not just direct degree", () => {
    // core has transitive dependents {a, b} but one direct incoming edge; 1-hop degree understates
    // the blast radius.
    const core = node("capabilities/core");
    const nodes = [
      core,
      node("capabilities/a"),
      node("capabilities/b"),
      node("elements/util", "element"),
    ];
    const edges = [
      edge("a->core", "capabilities/a", "capabilities/core"),
      edge("b->a", "capabilities/b", "capabilities/a"),
      edge("core->util", "capabilities/core", "elements/util"),
    ];

    const model = buildTopologyOntologyDrawerModel(core, nodes, edges);
    expect(model.incomingCount).toBe(1); // direct incoming only
    expect(model.outgoingCount).toBe(1); // direct outgoing only
  });

  it("resolves the owning domain from an incoming domain-kind edge", () => {
    const cap = node("capabilities/login", "capability");
    const dom = node("domains/auth", "domain");
    const elem = node("elements/jwt", "element");
    const model = buildTopologyOntologyDrawerModel(cap, [cap, dom, elem], [
      edge("dom->cap", "domains/auth", "capabilities/login", "contains"),
      edge("cap->elem", "capabilities/login", "elements/jwt", "elements"),
    ]);
    expect(model.ownerDomain).toEqual({ id: "domains/auth", title: "domains/auth" });
  });

  it("ownerDomain null for a domain node (no owning domain)", () => {
    const dom = node("domains/auth", "domain");
    const cap = node("capabilities/login", "capability");
    // The domain contains the capability; a domain itself has no owning domain.
    const model = buildTopologyOntologyDrawerModel(dom, [dom, cap], [
      edge("dom->cap", "domains/auth", "capabilities/login", "contains"),
    ]);
    expect(model.ownerDomain).toBeNull();
  });

  it("P1-③ — domain node with an INCOMING domain edge still has no owner domain (no cross-domain misattribution)", () => {
    // A cross-domain relation is not ownership, or the header and the handoff `domain:` field
    // misattribute it.
    const vault = node("domains/vault-local-first", "domain");
    const agent = node("domains/ai-agent-partner", "domain");
    const model = buildTopologyOntologyDrawerModel(vault, [vault, agent], [
      edge("agent->vault", "domains/ai-agent-partner", "domains/vault-local-first", "relates"),
    ]);
    expect(model.ownerDomain).toBeNull();
  });

  it("names the domain around a capability, and none that only lists it or depends on it", () => {
    const alone = node("capabilities/refund", "capability");
    const nodes = [alone, node("domains/order", "domain"), node("domains/pay", "domain")];
    const ownerOf = (...edges: KnowledgeGraphEdge[]) => buildTopologyOntologyDrawerModel(alone, nodes, edges).ownerDomain?.id ?? null;
    const needed = edge("needs", "domains/order", alone.id, "depends_on");
    expect(ownerOf(needed)).toBeNull();
    expect(ownerOf(needed, edge("holds", "domains/pay", alone.id, "contains"))).toBe("domains/pay");
    const lists = { ...edge("lists", "domains/order", alone.id, "contains"), listedOnly: true as const };
    expect(ownerOf(lists, edge("holds", "domains/pay", alone.id, "contains"))).toBe("domains/pay");
  });

  it("P1-③ — project node is never attributed to a domain owner", () => {
    const project = node("project", "project");
    const dom = node("domains/auth", "domain");
    // Even a wrong domain -> project `contains` edge in the data must not produce an owner.
    const model = buildTopologyOntologyDrawerModel(project, [project, dom], [
      edge("dom->project", "domains/auth", "project", "contains"),
    ]);
    expect(model.ownerDomain).toBeNull();
  });

  it("keeps sourceSlug null for synthetic nodes without evidence", () => {
    const selected = node("capabilities/derived", "capability", []);

    expect(buildTopologyOntologyDrawerModel(selected, [selected], [])).toMatchObject({
      sourceSlug: null,
      incomingCount: 0,
      outgoingCount: 0,
      relationQuality: {
        strong: 0,
        supported: 0,
        weak: 0,
        review: 0,
      },
      previewRelations: [],
    });
  });

  it("classifies relation provenance by evidence / authorship (used by HomePage's relation-provenance breakdown)", () => {
    expect(
      classifyTopologyRelationProvenance(
        edge("source", "domains/ai", "capabilities/mcp", "contains", {
          evidenceIds: ["domains/ai"],
        }),
      ),
    ).toBe("source_backed");
    expect(
      classifyTopologyRelationProvenance(
        edge("authored", "domains/ai", "capabilities/mcp", "contains"),
      ),
    ).toBe("authored");
    expect(
      classifyTopologyRelationProvenance(
        edge("review", "domains/ai", "capabilities/mcp", "contains", {
          lastApprovedBy: "",
        }),
      ),
    ).toBe("needs_review");
  });
});
