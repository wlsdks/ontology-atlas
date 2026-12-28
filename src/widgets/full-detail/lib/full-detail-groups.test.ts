import { describe, expect, it } from "vitest";
import { buildFullDetailGroups } from "./full-detail-groups";

describe("buildFullDetailGroups", () => {
  const nodes = [
    { id: "domain:a", title: "Domain A", kind: "domain" },
    { id: "capability:child-1", title: "Child One", kind: "capability" },
    { id: "element:child-2", title: "Child Two", kind: "element" },
    { id: "element:grandchild", title: "Grandchild", kind: "element" },
    { id: "capability:user", title: "User Capability", kind: "capability" },
    { id: "capability:dep", title: "Dep Capability", kind: "capability" },
    { id: "project:root", title: "Root Project", kind: "project" },
  ];

  const edges = [
    // domain:a contains capability:child-1, element:child-2 (outgoing containment)
    { from: "domain:a", to: "capability:child-1", type: "contains" },
    { from: "domain:a", to: "element:child-2", type: "contains" },
    // capability:child-1 itself contains element:grandchild
    { from: "capability:child-1", to: "element:grandchild", type: "contains" },
    // project:root contains domain:a (so domain:a "belongs to" project:root)
    { from: "project:root", to: "domain:a", type: "contains" },
    // capability:user depends_on domain:a → domain:a is "used by" capability:user
    { from: "capability:user", to: "domain:a", type: "depends_on" },
    // domain:a depends_on capability:dep → 「Depends on」 (what it depends on)
    { from: "domain:a", to: "capability:dep", type: "depends_on" },
  ];

  it('returns total 0 in every group for no edges', () => {
    const groups = buildFullDetailGroups("domain:a", nodes, []);
    expect(groups.contains.total).toBe(0);
    expect(groups.usedBy.total).toBe(0);
    expect(groups.dependsOn.total).toBe(0);
    expect(groups.belongsTo.total).toBe(0);
    expect(groups.related.total).toBe(0);
  });

  it('puts a related link either way in related, never in a direction', () => {
    const groups = buildFullDetailGroups("domain:a", nodes, [
      { from: "domain:a", to: "capability:dep", type: "related_to" },
      { from: "capability:child-1", to: "domain:a", type: "related_to" },
    ]);
    expect(groups.related.rows.map((row) => row.id)).toEqual(["capability:dep", "capability:child-1"]);
    expect(groups.usedBy.total + groups.dependsOn.total).toBe(0);
  });

  it('puts a broader concept among the related, and keeps one that is also depended on', () => {
    const groups = buildFullDetailGroups("domain:a", nodes, [
      { from: "domain:a", to: "capability:dep", type: "is_a" },
      { from: "domain:a", to: "capability:user", type: "is_a" },
      { from: "domain:a", to: "capability:user", type: "depends_on" },
    ]);
    expect(groups.related.rows.map((row) => row.id)).toEqual(["capability:dep"]);
    expect(groups.dependsOn.rows.map((row) => row.id)).toEqual(["capability:user"]);
  });

  it('puts outgoing containment in contains with the grandchild count as childCount', () => {
    const groups = buildFullDetailGroups("domain:a", nodes, edges);
    expect(groups.contains.total).toBe(2);
    const child1 = groups.contains.rows.find((r) => r.id === "capability:child-1");
    expect(child1?.childCount).toBe(1); // grandchild
    const child2 = groups.contains.rows.find((r) => r.id === "element:child-2");
    expect(child2?.childCount).toBe(0);
  });

  it('puts incoming containment in belongsTo with the parent\'s child count as childCount', () => {
    const groups = buildFullDetailGroups("domain:a", nodes, edges);
    expect(groups.belongsTo.total).toBe(1);
    expect(groups.belongsTo.rows[0].id).toBe("project:root");
    expect(groups.belongsTo.rows[0].childCount).toBe(1);
  });

  it('puts incoming non-containment in usedBy', () => {
    const groups = buildFullDetailGroups("domain:a", nodes, edges);
    expect(groups.usedBy.total).toBe(1);
    expect(groups.usedBy.rows[0].id).toBe("capability:user");
  });

  it('leaves out what only lists a concept, at both ends, as the list and the map do', () => {
    const shared = [
      { from: "capability:child-1", to: "element:grandchild", type: "contains" },
      { from: "capability:user", to: "element:grandchild", type: "contains", listedOnly: true as const },
    ];
    expect(buildFullDetailGroups("capability:child-1", nodes, shared).contains.rows.map((row) => row.id)).toEqual(["element:grandchild"]);
    expect(buildFullDetailGroups("capability:user", nodes, shared).contains.total).toBe(0);
    expect(buildFullDetailGroups("element:grandchild", nodes, shared).belongsTo.rows.map((row) => row.id)).toEqual(["capability:child-1"]);
  });

  it('puts outgoing non-containment in dependsOn', () => {
    const groups = buildFullDetailGroups("domain:a", nodes, edges);
    expect(groups.dependsOn.total).toBe(1);
    expect(groups.dependsOn.rows[0].id).toBe("capability:dep");
  });

  it('returns the full uncapped list', () => {
    const manyEdges = Array.from({ length: 12 }, (_, i) => ({
      from: "domain:a",
      to: `element:e${i}`,
      type: "contains",
    }));
    const manyNodes = [
      ...nodes,
      ...Array.from({ length: 12 }, (_, i) => ({
        id: `element:e${i}`,
        title: `E${i}`,
        kind: "element",
      })),
    ];
    const groups = buildFullDetailGroups("domain:a", manyNodes, manyEdges);
    expect(groups.contains.total).toBe(12);
    expect(groups.contains.rows).toHaveLength(12);
  });

  it('classifies containment authored as belongs_to in the reverse direction', () => {
    // belongs_to encodes containment child to parent, the opposite of `contains`.
    const belongsToEdges = [
      { from: "capability:child-1", to: "domain:a", type: "belongs_to" },
    ];
    const groups = buildFullDetailGroups("domain:a", nodes, belongsToEdges);
    expect(groups.contains.total).toBe(1);
    expect(groups.contains.rows[0].id).toBe("capability:child-1");
    expect(groups.belongsTo.total).toBe(0);

    const fromChildGroups = buildFullDetailGroups(
      "capability:child-1",
      nodes,
      belongsToEdges,
    );
    expect(fromChildGroups.belongsTo.total).toBe(1);
    expect(fromChildGroups.belongsTo.rows[0].id).toBe("domain:a");
    expect(fromChildGroups.contains.total).toBe(0);
  });

  it('keeps one row per bucket for a neighbour with two relation types in one direction', () => {
    const dupEdges = [
      { from: "domain:a", to: "capability:dep", type: "depends_on" },
      { from: "domain:a", to: "capability:dep", type: "related_to" },
    ];
    const groups = buildFullDetailGroups("domain:a", nodes, dupEdges);
    expect(groups.dependsOn.total).toBe(1);
    expect(groups.dependsOn.rows).toHaveLength(1);
  });

  it('flags fresh rows from changedIds', () => {
    const groups = buildFullDetailGroups(
      "domain:a",
      nodes,
      edges,
      new Set(["capability:child-1"]),
    );
    const row = groups.contains.rows.find((r) => r.id === "capability:child-1");
    expect(row?.fresh).toBe(true);
    const other = groups.contains.rows.find((r) => r.id === "element:child-2");
    expect(other?.fresh).toBe(false);
  });

  it('counts authored containment edges in either direction, including duplicates and unresolved children', () => {
    const mixed = [
      { from: "domain:a", to: "capability:child-1", type: "contains" },
      { from: "capability:child-1", to: "element:grandchild", type: "contains" },
      { from: "capability:child-1", to: "element:grandchild", type: "contains" },
      { from: "element:grandchild", to: "capability:child-1", type: "belongs_to" },
      { from: "capability:child-1", to: "element:missing", type: "contains" },
      { from: "capability:child-1", to: "capability:child-1", type: "contains" },
      { from: "capability:child-1", to: "domain:a", type: "depends_on" },
    ];
    const groups = buildFullDetailGroups("domain:a", nodes, mixed);
    expect(groups.contains.rows).toEqual([{
      id: "capability:child-1", title: "Child One", kind: "capability",
      childCount: 5, fresh: false,
    }]);
    expect(groups.usedBy.rows[0]?.childCount).toBe(5);
    expect(buildFullDetailGroups("domain:a", nodes, []).contains.rows).toEqual([]);
  });
});
