import { describe, expect, it } from "vitest";
import type { KnowledgeGraphEdge, KnowledgeGraphNode } from "@/entities/knowledge-graph";
import type { DomainCompositionRow } from "./domain-composition";
import { buildDomainRelations } from "./domain-relations";

const node = (id: string, kind: string, title: string): KnowledgeGraphNode => ({
  id,
  title,
  kind,
  projectIds: ["shop"],
  evidenceIds: [],
  lastApprovedAt: new Date(0),
  lastApprovedBy: "test",
});
const edge = (from: string, to: string, type = "contains"): KnowledgeGraphEdge => ({
  id: `${from}-${type}-${to}`,
  from,
  to,
  type,
  projectIds: [],
  evidenceIds: [],
  lastApprovedAt: new Date(0),
  lastApprovedBy: "test",
});

/** The project's domains as its page lists them; relations are counted by their id and name alone. */
const domainsOf = (nodes: readonly KnowledgeGraphNode[], ...ids: string[]): DomainCompositionRow[] =>
  ids.map((id) => ({
    id,
    title: nodes.find((one) => one.id === id)!.title,
    definition: null,
    capabilityCount: 0,
    elementCount: 0,
    total: 0,
    capabilities: [],
    looseElements: [],
  }));

/** The e2e fixture's storefront: three domains, seven relations across them, three inside one. */
function storefront() {
  const nodes = [
    node("domain:orders", "domain", "Orders"),
    node("domain:settlement", "domain", "Settlement"),
    node("domain:catalog", "domain", "Catalog"),
    ...["checkout", "cart", "history"].map((slug) => node(`capability:${slug}`, "capability", slug)),
    ...["invoice", "ledger", "tax", "probe"].map((slug) => node(`capability:${slug}`, "capability", slug)),
    ...["product", "search", "inventory"].map((slug) => node(`capability:${slug}`, "capability", slug)),
    node("element:gateway", "element", "gateway"),
  ];
  const edges = [
    ...["checkout", "cart", "history"].map((slug) => edge("domain:orders", `capability:${slug}`)),
    ...["invoice", "ledger", "tax", "probe"].map((slug) => edge("domain:settlement", `capability:${slug}`)),
    ...["product", "search", "inventory"].map((slug) => edge("domain:catalog", `capability:${slug}`)),
    edge("capability:checkout", "element:gateway"),
    edge("capability:checkout", "capability:invoice", "related_to"),
    edge("capability:checkout", "capability:product", "related_to"),
    edge("capability:cart", "capability:ledger", "related_to"),
    edge("capability:cart", "capability:search", "related_to"),
    edge("capability:history", "capability:tax", "related_to"),
    edge("capability:history", "capability:inventory", "related_to"),
    edge("capability:product", "capability:invoice", "related_to"),
    // Inside one domain: not counted.
    edge("capability:history", "capability:checkout", "depends_on"),
    edge("capability:ledger", "capability:invoice", "depends_on"),
  ];
  return { nodes, edges };
}

describe("buildDomainRelations", () => {
  it("counts the fixture's relations per domain pair, larger counts first, each pair's concepts named", () => {
    const { nodes, edges } = storefront();
    const domains = domainsOf(nodes, "domain:orders", "domain:settlement", "domain:catalog");
    const relations = buildDomainRelations(nodes, edges, domains);
    expect(relations.total).toBe(7);
    expect(relations.pairs.map((pair) => `${pair.from.title}-${pair.to.title} ${pair.count}`)).toEqual([
      "Orders-Settlement 3",
      "Orders-Catalog 3",
      "Catalog-Settlement 1",
    ]);
    expect(relations.pairs[0].concepts).toEqual([
      { from: "checkout", to: "invoice" },
      { from: "cart", to: "ledger" },
      { from: "history", to: "tax" },
    ]);
  });

  it("reaches a domain through an element, counts a concept pair once in either direction, and turns a pair to the direction most of it runs", () => {
    const { nodes, edges } = storefront();
    const more = [
      ...edges,
      edge("element:gateway", "capability:tax", "uses"),
      edge("capability:invoice", "capability:checkout", "depends_on"),
      edge("capability:tax", "capability:cart", "uses"),
      edge("capability:ledger", "capability:history", "uses"),
    ];
    const domains = domainsOf(nodes, "domain:orders", "domain:settlement", "domain:catalog");
    const orders = buildDomainRelations(nodes, more, domains).pairs.find((pair) => pair.count === 6)!;
    // gateway→tax adds one; invoice→checkout repeats checkout–invoice; tax→cart and ledger→history are new.
    expect(orders.from.title).toBe("Orders");
    expect(orders.concepts).toContainEqual({ from: "gateway", to: "tax" });
    expect(orders.concepts).toContainEqual({ from: "cart", to: "tax" });

    const reversed = [...edges.filter((each) => each.type === "contains"), ...["invoice", "ledger", "tax"].map((slug) => edge(`capability:${slug}`, "capability:checkout", "uses"))];
    const turned = buildDomainRelations(nodes, reversed, domains).pairs[0];
    expect([turned.from.title, turned.to.title]).toEqual(["Settlement", "Orders"]);
    expect(turned.concepts[0]).toEqual({ from: "invoice", to: "checkout" });
  });

  it("has nothing to pair with fewer than two domains", () => {
    const { nodes, edges } = storefront();
    const domains = domainsOf(nodes, "domain:orders", "domain:settlement", "domain:catalog");
    expect(buildDomainRelations(nodes, edges, domains.slice(0, 1))).toEqual({ pairs: [], total: 0 });
  });
});
