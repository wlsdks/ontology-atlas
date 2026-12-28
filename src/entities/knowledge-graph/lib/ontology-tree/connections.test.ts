import { describe, expect, it } from "vitest";
import { buildConnections, groupConnectionsByRole } from "./connections";

const nodes = [
  { id: "capability:checkout", title: "Checkout", kind: "capability" },
  { id: "capability:payment", title: "Payment", kind: "capability" },
  { id: "capability:cart", title: "Cart", kind: "capability" },
  { id: "document:adr-2", title: "ADR 2", kind: "document" },
];

describe("buildConnections", () => {
  it("carries each relation's recorded reason onto its row, and none where none was written", () => {
    const rows = buildConnections("capability:checkout", nodes, [
      { from: "capability:checkout", to: "capability:payment", type: "depends_on", label: "  Payment must clear before an order exists.  " },
      { from: "capability:cart", to: "capability:checkout", type: "depends_on" },
      { from: "capability:cart", to: "capability:checkout", type: "relates", label: "   " },
    ]);
    expect(rows.map((row) => [row.id, row.direction, row.reason])).toEqual([
      ["capability:payment", "outgoing", "Payment must clear before an order exists."],
      ["capability:cart", "incoming", null],
      ["capability:cart", "incoming", null],
    ]);
  });
});

describe("what a concept is connected to", () => {
  const shared = [
    ...nodes,
    { id: "element:cart", title: "Cart", kind: "element" },
    { id: "document:guide", title: "Guide", kind: "document" },
  ];
  const rolesOf = (id: string, edges: Parameters<typeof buildConnections>[2]) => {
    const roles = groupConnectionsByRole(buildConnections(id, shared, edges));
    return Object.fromEntries(Object.entries<{ id: string }[]>({ ...roles }).map(([role, rows]) => [role, rows.map((row) => row.id)]).filter(([, ids]) => ids.length > 0));
  };

  it("is not what only lists it, nor what it only lists", () => {
    const edges = [
      { from: nodes[0]!.id, to: "element:cart", type: "contains" },
      { from: nodes[1]!.id, to: "element:cart", type: "contains", listedOnly: true as const },
    ];
    expect(rolesOf(nodes[0]!.id, edges)).toEqual({ contains: ["element:cart"] });
    expect(rolesOf(nodes[1]!.id, edges)).toEqual({});
    expect(rolesOf("element:cart", edges)).toEqual({ belongsTo: [nodes[0]!.id] });
  });

  it("is not used by a document about it, which the map does not draw", () => {
    const edges = [
      { from: "document:guide", to: nodes[0]!.id, type: "describes" },
      { from: nodes[1]!.id, to: nodes[0]!.id, type: "depends_on" },
    ];
    expect(rolesOf(nodes[0]!.id, edges)).toEqual({ usedBy: [nodes[1]!.id] });
  });
});

describe("groupConnectionsByRole", () => {
  it("keeps a reason when a parallel copy of the relation is the one that wrote it", () => {
    const rows = buildConnections("capability:checkout", nodes, [
      { from: "capability:checkout", to: "capability:payment", type: "depends_on" },
      { from: "capability:checkout", to: "capability:payment", type: "uses", label: "Charges the card." },
    ]);
    const groups = groupConnectionsByRole(rows);
    expect(groups.dependsOn).toHaveLength(1);
    expect(groups.dependsOn[0]).toMatchObject({ reason: "Charges the card.", relationTypes: ["depends_on", "uses"] });
  });

  it("keeps the first reason when both copies wrote one", () => {
    const rows = buildConnections("capability:checkout", nodes, [
      { from: "capability:checkout", to: "capability:payment", type: "depends_on", label: "First." },
      { from: "capability:checkout", to: "capability:payment", type: "uses", label: "Second." },
    ]);
    expect(groupConnectionsByRole(rows).dependsOn[0]!.reason).toBe("First.");
  });
});
