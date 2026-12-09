import { describe, expect, it } from "vitest";
import type { KnowledgeGraphEdge, KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { buildProjectDomainComposition } from "./domain-composition";

function n(id: string, kind: string, projectIds: string[] = [], title?: string): KnowledgeGraphNode {
  return {
    id,
    title: title ?? id,
    kind,
    projectIds,
    evidenceIds: [],
    lastApprovedAt: new Date(0),
    lastApprovedBy: "test",
  };
}

function contains(from: string, to: string): KnowledgeGraphEdge {
  return {
    id: `${from}--contains-->${to}`,
    from,
    to,
    type: "contains",
    projectIds: [],
    evidenceIds: [],
    lastApprovedAt: new Date(0),
    lastApprovedBy: "test",
  };
}

const SLUG = "ontology-atlas";

describe("buildProjectDomainComposition", () => {
  it("returns an empty composition when the project has no domain nodes", () => {
    const result = buildProjectDomainComposition([], [], SLUG);
    expect(result).toEqual({ domains: [], maxTotal: 0 });
  });

  it("counts capabilities and elements assigned (transitively) to a domain", () => {
    const nodes = [
      n("domain:views", "domain", [SLUG], "Views"),
      n("capability:a", "capability", [SLUG], "Capability A"),
      n("capability:b", "capability", [SLUG], "Capability B"),
      n("element:x", "element", [SLUG], "Element X"),
      n("element:y", "element", [SLUG], "Element Y"),
      n("element:z", "element", [SLUG], "Element Z"),
    ];
    const edges = [
      contains("domain:views", "capability:a"),
      contains("domain:views", "capability:b"),
      contains("domain:views", "element:x"),
      // Nested under capability:a, still rolled up to the domain.
      contains("capability:a", "element:y"),
      contains("capability:a", "element:z"),
    ];
    const result = buildProjectDomainComposition(nodes, edges, SLUG);
    expect(result.domains).toHaveLength(1);
    const [views] = result.domains;
    expect(views.title).toBe("Views");
    expect(views.capabilityCount).toBe(2);
    expect(views.elementCount).toBe(3);
    expect(views.total).toBe(5);
    expect(result.maxTotal).toBe(5);
  });

  it("lists the elements a capability contains directly, under the parent the census counts them in", () => {
    const nodes = [
      n("domain:views", "domain", [SLUG], "Views"),
      n("capability:a", "capability", [SLUG], "Capability A"),
      n("element:y", "element", [SLUG], "Element Y"),
      n("element:x", "element", [SLUG], "Element X"),
      n("element:nested", "element", [SLUG], "Nested"),
      n("element:elsewhere", "element", [SLUG], "Elsewhere"),
    ];
    const edges = [
      contains("domain:views", "capability:a"),
      contains("capability:a", "element:y"),
      contains("capability:a", "element:x"),
      contains("element:x", "element:nested"),
      // A second parent loses to the first, as it does in the census.
      contains("domain:views", "element:elsewhere"),
      contains("capability:a", "element:elsewhere"),
    ];
    const [views] = buildProjectDomainComposition(nodes, edges, SLUG).domains;
    const [capability] = views.capabilities;
    expect(capability.elements.map((element) => element.title)).toEqual(["Element X", "Element Y"]);
    expect(capability.elementCount).toBe(3);
    expect(views.looseElements.map((element) => element.title), "an element the domain holds first sits outside every capability").toEqual(["Elsewhere"]);
  });

  it("weighs a capability nested in another by its own elements, so the cells sum to the census", () => {
    const elements = Array.from({ length: 5 }, (_, index) => n(`element:e${index}`, "element", [SLUG]));
    const nodes = [n("domain:views", "domain", [SLUG]), n("capability:a", "capability", [SLUG]), n("capability:b", "capability", [SLUG]), ...elements];
    const edges = [contains("domain:views", "capability:a"), contains("capability:a", "capability:b"), ...elements.map((element) => contains("capability:b", element.id))];
    const [views] = buildProjectDomainComposition(nodes, edges, SLUG).domains;
    expect(views.total).toBe(7);
    const own = Object.fromEntries(views.capabilities.map((capability) => [capability.id, capability.ownElementCount]));
    expect(own).toEqual({ "capability:a": 0, "capability:b": 5 });
    const cellWeights = views.capabilities.reduce((sum, capability) => sum + 1 + capability.ownElementCount, 0) + views.looseElements.length;
    expect(cellWeights).toBe(views.total);
  });

  it("orders every capability by degree (connectivity) desc, then title asc", () => {
    const nodes = [
      n("domain:views", "domain", [SLUG], "Views"),
      n("capability:a", "capability", [SLUG], "Alpha"),
      n("capability:b", "capability", [SLUG], "Bravo"),
      n("capability:c", "capability", [SLUG], "Charlie"),
      n("element:e1", "element", [SLUG]),
    ];
    const edges = [
      contains("domain:views", "capability:a"),
      contains("domain:views", "capability:b"),
      contains("domain:views", "capability:c"),
      contains("capability:b", "element:e1"),
      // An extra edge ranks capability:b above a and c.
      contains("capability:a", "capability:b"),
    ];
    const result = buildProjectDomainComposition(nodes, edges, SLUG);
    const [views] = result.domains;
    expect(views.capabilities.map((cap) => cap.title)).toEqual(["Bravo", "Alpha", "Charlie"]);
    expect(views.capabilities[0]).toEqual({ id: "capability:b", title: "Bravo", docSlug: null, elementCount: 1, ownElementCount: 1, elements: [{ id: "element:e1", title: "element:e1", docSlug: null }] });
    expect(views.capabilityCount).toBe(3);
  });

  it("sorts domains by total count desc, tie-broken by title asc", () => {
    const nodes = [
      n("domain:small", "domain", [SLUG], "Small"),
      n("domain:big", "domain", [SLUG], "Big"),
      n("capability:big1", "capability", [SLUG]),
      n("capability:big2", "capability", [SLUG]),
    ];
    const edges = [contains("domain:big", "capability:big1"), contains("domain:big", "capability:big2")];
    const result = buildProjectDomainComposition(nodes, edges, SLUG);
    expect(result.domains.map((d) => d.title)).toEqual(["Big", "Small"]);
    expect(result.maxTotal).toBe(2);
  });

  it("counts members reached by containment regardless of projectIds, matching the four-surface census", () => {
    // Filtering by projectIds made this count disagree with the map INDEX, insights and `/projects`.
    const nodes = [
      n("domain:views", "domain", [SLUG], "Views"),
      n("capability:foreign", "capability", ["other-project"]),
    ];
    const edges = [contains("domain:views", "capability:foreign")];
    const result = buildProjectDomainComposition(nodes, edges, SLUG);
    expect(result.domains[0].capabilityCount).toBe(1);
  });

  it("defines a domain by the first sentence of its own summary, and draws no line without one", () => {
    const nodes = [
      { ...n("domain:views", "domain", [SLUG], "Views"), summary: "Everything a person sees. It renders the map." },
      n("domain:quiet", "domain", [SLUG], "Quiet"),
    ];
    const result = buildProjectDomainComposition(nodes, [], SLUG);
    const byTitle = new Map(result.domains.map((domain) => [domain.title, domain.definition]));
    expect(byTitle.get("Views")).toBe("Everything a person sees.");
    expect(byTitle.get("Quiet")).toBeNull();
  });
});
