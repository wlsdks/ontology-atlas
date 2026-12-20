import { describe, expect, it } from "vitest";
import { resolveActiveNavRailItem } from "./resolve-active-item";

describe("resolveActiveNavRailItem", () => {
  it("matches root and /topology to map", () => {
    expect(resolveActiveNavRailItem("/")).toBe("map");
    expect(resolveActiveNavRailItem("/topology")).toBe("map");
    expect(resolveActiveNavRailItem("/topology/")).toBe("map");
  });

  it("holds the map's Documents view at /docs under the Map destination", () => {
    expect(resolveActiveNavRailItem("/docs")).toBe("map");
    expect(resolveActiveNavRailItem("/docs/")).toBe("map");
  });

  it("folds the retired /ontology/edit builder route into the map workbench", () => {
    expect(resolveActiveNavRailItem("/ontology/edit")).toBe("map");
    expect(resolveActiveNavRailItem("/ontology/edit/")).toBe("map");
  });

  it("folds /ontology/studio compatibility links into the map workbench", () => {
    expect(resolveActiveNavRailItem("/ontology/studio")).toBe("map");
    expect(resolveActiveNavRailItem("/ontology/studio/")).toBe("map");
  });

  it("matches both additive Architecture and preserved Git destinations", () => {
    expect(resolveActiveNavRailItem("/architecture/")).toBe("architecture");
    expect(resolveActiveNavRailItem("/git/")).toBe("git");
  });

  it("matches /projects and /project/[slug] to projects", () => {
    expect(resolveActiveNavRailItem("/projects/")).toBe("projects");
    expect(resolveActiveNavRailItem("/project/foo")).toBe("projects");
  });

  it("does not treat the bare /ontology redirect page as any rail item (it thin-redirects to /topology)", () => {
    // /ontology/ redirects immediately, so no rail item is highlighted.
    expect(resolveActiveNavRailItem("/ontology/")).toBeNull();
  });

  it("returns null for unrelated routes", () => {
    expect(resolveActiveNavRailItem("/download/")).toBeNull();
  });

  it("falls back to / behavior for an empty pathname", () => {
    expect(resolveActiveNavRailItem("")).toBe("map");
  });

  it("marks the Agents tile on Agent setup where the rail draws no setup tile, and the setup tile where it does", () => {
    const codebase = new Set(["map", "architecture", "forYou", "workStatus", "changes", "git"] as const);
    const wiki = new Set(["library", "automations", "agents", "git"] as const);
    expect(resolveActiveNavRailItem("/agents/", codebase)).toBe("workStatus");
    expect(resolveActiveNavRailItem("/work-status/", codebase)).toBe("workStatus");
    expect(resolveActiveNavRailItem("/agents/", wiki)).toBe("agents");
    expect(resolveActiveNavRailItem("/agents/")).toBe("agents");
  });
});
