import { describe, expect, it } from "vitest";
import type { KnowledgeGraphEdge, KnowledgeGraphNode } from "../../model";
import {
  buildContainmentParents,
  nearestDomainId,
} from "./graph-structure";

const node = (
  id: string,
  kind = "capability",
  approvedAt = new Date("2026-04-27T00:00:00Z"),
): KnowledgeGraphNode => ({
  id,
  title: id,
  kind,
  projectIds: [],
  evidenceIds: [],
  lastApprovedAt: approvedAt,
  lastApprovedBy: "test",
});
const edge = (id: string, from: string, to: string): KnowledgeGraphEdge => ({
  id,
  from,
  to,
  type: "depends_on",
  projectIds: [],
  evidenceIds: [],
  lastApprovedAt: new Date("2026-04-27T00:00:00Z"),
  lastApprovedBy: "test",
});

describe("nearestDomainId", () => {
  it("returns null when containment cycles", () => {
    const nodes = [
      node("domain:auth", "domain"),
      node("capability:login", "capability"),
      node("capability:session", "capability"),
    ];
    const edges: KnowledgeGraphEdge[] = [
      { ...edge("e1", "capability:session", "capability:login"), type: "contains" },
      { ...edge("e2", "capability:login", "capability:session"), type: "contains" },
    ];
    const nodeById = new Map(nodes.map((n) => [n.id, n] as const));
    const parentOf = buildContainmentParents(edges, nodeById);

    expect(nearestDomainId(nodes[1], parentOf, nodeById)).toBeNull();
    expect(nearestDomainId(nodes[0], parentOf, nodeById)).toBe("domain:auth");
  });
});
