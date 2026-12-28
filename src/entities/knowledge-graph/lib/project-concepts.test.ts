import { describe, expect, it } from "vitest";

import { projectChangedAtMs } from "./project-concepts";

const project = { slug: "shop", noteSlug: "project", updatedAt: new Date("2026-01-02T00:00:00Z") };
const concept = (id: string, source: string, projectIds = ["shop"]) => ({ id, projectIds, evidenceIds: [source] });

describe("projectChangedAtMs", () => {
  it("is the newest change among the project's own document and those of what it holds", () => {
    const nodes = [concept("project:shop", "project", []), concept("domain:orders", "domains/orders"), concept("capability:pay", "capabilities/pay"), concept("capability:other", "capabilities/other", ["blog"])];
    const dates = new Map([
      ["project", "2026-11-01T00:00:00Z"],
      ["domains/orders", "2026-11-13T00:00:00Z"],
      ["capabilities/pay", "2026-12-09T00:00:00Z"],
      ["capabilities/other", "2026-12-20T00:00:00Z"],
    ]);
    expect(projectChangedAtMs(project, nodes, dates)).toBe(Date.parse("2026-12-09T00:00:00Z"));
  });

  it("is what the project's row says where no document is dated, and nothing where that is unreadable", () => {
    expect(projectChangedAtMs(project, [concept("domain:orders", "domains/orders")], new Map())).toBe(Date.parse("2026-01-02T00:00:00Z"));
    expect(projectChangedAtMs({ ...project, updatedAt: "not a date" }, [], new Map())).toBeNull();
  });
});
