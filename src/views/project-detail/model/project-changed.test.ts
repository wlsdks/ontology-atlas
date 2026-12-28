import { describe, expect, it } from "vitest";
import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { buildProjectChanged } from "./project-changed";

const SLUG = "shop";
const NOW = new Date(2026, 11, 9, 9).getTime();
const daysBack = (days: number) => new Date(2026, 11, 9 - days, 8).getTime();

function node(id: string, title: string, projectIds: string[] = [SLUG], display?: string): KnowledgeGraphNode {
  return {
    id,
    title,
    ...(display ? { display } : {}),
    kind: id.split(":")[0]!,
    projectIds,
    evidenceIds: [],
    lastApprovedAt: new Date(0),
    lastApprovedBy: "test",
  };
}

describe("buildProjectChanged", () => {
  it("keeps only this project's concepts from the lens window, the project itself included", () => {
    const nodes = [node("capability:pay", "Pay"), node("capability:ship", "Ship", ["other"]), node(`project:${SLUG}`, "Shop", [])];
    const lens = [
      { id: "capability:pay", changedAtMs: daysBack(1) },
      { id: "capability:ship", changedAtMs: daysBack(0) },
      { id: `project:${SLUG}`, changedAtMs: daysBack(2) },
    ];
    const result = buildProjectChanged(lens, nodes, SLUG, "en", NOW);
    expect(result.total).toBe(2);
    expect([...result.changedIds]).toEqual(["capability:pay", `project:${SLUG}`]);
  });

  it("orders the changes newest first, ties by the display name", () => {
    const nodes = ["a", "b", "c", "d"].map((s) => node(`capability:${s}`, s.toUpperCase()));
    nodes[3] = node("capability:d", "D", [SLUG], "Aardvark");
    const lens = [
      { id: "capability:a", changedAtMs: daysBack(3) },
      { id: "capability:b", changedAtMs: daysBack(0) },
      { id: "capability:c", changedAtMs: daysBack(1) },
      { id: "capability:d", changedAtMs: daysBack(1) },
    ];
    const result = buildProjectChanged(lens, nodes, SLUG, "en", NOW);
    expect(result.rows.map((r) => r.name)).toEqual(["B", "Aardvark", "C", "A"]);
    expect(result.total).toBe(4);
  });

  it("calls a change at 23:00 yesterday's at 09:00 the next morning, as the panel beside the map does", () => {
    const lens = [{ id: "capability:pay", changedAtMs: new Date(2026, 11, 8, 23).getTime() }];
    expect(buildProjectChanged(lens, [node("capability:pay", "Pay")], SLUG, "en", NOW).rows).toMatchObject([{ agoDays: 1 }]);
  });

  it("ignores a lens row whose concept is no longer in the folder", () => {
    const result = buildProjectChanged([{ id: "capability:deleted", changedAtMs: daysBack(0) }], [], SLUG, "en", NOW);
    expect(result).toMatchObject({ rows: [], total: 0 });
  });
});
