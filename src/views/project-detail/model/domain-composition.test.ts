import { describe, expect, it } from "vitest";
import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import type { ProjectFacts } from "@/shared/lib/open-vault/tree-facts-protocol";
import { projectHoldings } from "./domain-composition";

const node = (id: string, title: string, own: Partial<KnowledgeGraphNode> = {}): KnowledgeGraphNode => ({
  id,
  title,
  kind: id.split(":")[0],
  projectIds: ["shop"],
  evidenceIds: [],
  lastApprovedAt: new Date(0),
  lastApprovedBy: "test",
  ...own,
});

const nodes = [
  node("domain:pay", "Pay", { display: "Payments", summary: "Everything a person pays with. It keeps the receipts." }),
  node("capability:take", "Take", { evidenceIds: ["capabilities/take"], hasOwnDocument: true }),
  node("element:till", "Till", { evidenceIds: ["capabilities/take"], hasOwnDocument: false }),
  node("domain:quiet", "Quiet"),
  node("capability:adrift", "Adrift", { display: "On its own", projectIds: [] }),
];

const facts: ProjectFacts = {
  domains: 2,
  capabilities: 1,
  elements: 2,
  documents: 0,
  relations: 3,
  composition: [
    { concept: 0, capabilities: 1, elements: 2, held: [{ concept: 1, elements: 1, ownElements: 1, direct: [2] }], loose: [2] },
    { concept: 3, capabilities: 0, elements: 0, held: [], loose: [] },
  ],
  unheld: [4],
};

describe("projectHoldings", () => {
  it("names every position Rust answered, with the document each concept has of its own", () => {
    const till = { id: "element:till", title: "Till", docSlug: null };
    const { composition, ...figures } = projectHoldings(nodes, facts);
    expect(figures).toEqual({ domains: 2, capabilities: 1, elements: 2, documents: 0, relations: 3, unheld: [{ id: "capability:adrift", title: "On its own" }] });
    expect(composition[0]).toMatchObject({
      id: "domain:pay",
      title: "Payments",
      total: 3,
      capabilities: [{ id: "capability:take", title: "Take", docSlug: "capabilities/take", elementCount: 1, ownElementCount: 1, elements: [till] }],
      looseElements: [till],
    });
  });

  it("defines a domain by the first sentence of its own summary, and draws no line without one", () => {
    const [pay, quiet] = projectHoldings(nodes, facts).composition;
    expect(pay.definition).toBe("Everything a person pays with.");
    expect(quiet.definition).toBeNull();
  });
});
