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

  it("lights Map on /projects and /project/[slug], which open from its View menu", () => {
    expect(resolveActiveNavRailItem("/projects/")).toBe("map");
    expect(resolveActiveNavRailItem("/project/foo")).toBe("map");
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

  it("marks Agent setup and the board of running sessions apart", () => {
    expect(resolveActiveNavRailItem("/agents/")).toBe("agents");
    expect(resolveActiveNavRailItem("/work-status/")).toBe("workStatus");
  });
});
