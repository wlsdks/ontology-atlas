import { describe, expect, it } from "vitest";

import { readVaultMapSummary } from "./map-summary";

const pack = (bytes: number[]) => btoa(String.fromCharCode(...bytes));

/** A shop: its project, the Orders and Payments domains, and Refund and its file under Payments. */
const SUMMARY = {
  format: 2,
  counts: { project: 1, domain: 2, capability: 1, element: 1 },
  nodes: pack([0, 1, 1, 2, 3]),
  edges: pack([0, 1, 0, 2, 2, 3, 3, 4, 3, 1]),
  tree: 4,
  labels: [[1, "Orders"], [2, "Payments"]],
  held: [[1, 0], [2, 2]],
};

describe("readVaultMapSummary", () => {
  it("reads nothing from an older record, another format, or damaged data", () => {
    expect(readVaultMapSummary(undefined)).toBeNull();
    expect(readVaultMapSummary({ ...SUMMARY, format: 3 })).toBeNull();
    expect(readVaultMapSummary({ ...SUMMARY, nodes: "%%%" })).toBeNull();
    expect(readVaultMapSummary({ ...SUMMARY, counts: { project: -1 } })).toBeNull();
  });

  it("names the domains in the reader's language where the map has it, else by their titles", () => {
    const names = (summary: object, locale?: string) => [...readVaultMapSummary(summary, locale)!.labels.values()];
    const korean = { ...SUMMARY, localized: { ko: [[2, "\uACB0\uC81C"]] } };
    expect(names(korean, "ko")).toEqual(["Orders", "\uACB0\uC81C"]);
    expect(names(korean, "ja")).toEqual(["Orders", "Payments"]);
    expect(names(SUMMARY, "ko")).toEqual(["Orders", "Payments"]);
    expect(names({ ...SUMMARY, localized: "damaged" }, "ko")).toEqual(["Orders", "Payments"]);
  });

  it("still reads a format 1 record: its kinds beside their old places, and no totals", () => {
    const v1 = {
      format: 1,
      counts: { project: 1, domain: 1, capability: 1, element: 0 },
      // kind, x, y per concept: project at the centre, a domain, a capability under it.
      nodes: pack([0, 127, 127, 1, 127, 40, 2, 127, 10]),
      edges: pack([0, 1, 1, 2]),
      tree: 2,
      labels: [[1, "Payments"]],
    };
    const picture = readVaultMapSummary(v1)!;
    expect(picture.nodes.map((node) => node.kind)).toEqual(["project", "domain", "capability"]);
    expect(picture.treeEdgeCount).toBe(2);
    expect(picture.labels.get(1)).toBe("Payments");
    expect(picture.held).toBeNull();
  });

  it("drops a stored total that names no domain or is not a count", () => {
    const picture = readVaultMapSummary({ ...SUMMARY, held: [[0, 5], [1, -2], [2, 1], [99, 1], "x"] })!;
    expect([...picture.held!.entries()]).toEqual([[2, 1]]);
  });

  it("drops a stored tree edge that loops or does not run from a parent to a later child", () => {
    const base = { ...SUMMARY, nodes: pack([0, 1, 2]), tree: 2, labels: [], held: [] };
    const looped = readVaultMapSummary({ ...base, edges: pack([0, 1, 1, 2, 2, 1]), tree: 3 })!;
    expect(looped.edges).toEqual([[0, 1], [1, 2]]);
    expect(looped.treeEdgeCount).toBe(2);
    const selfLoop = readVaultMapSummary({ ...base, edges: pack([0, 1, 1, 1]), tree: 2 })!;
    expect(selfLoop.edges).toEqual([[0, 1]]);
    expect(selfLoop.treeEdgeCount).toBe(1);
  });

  it("drops an edge or label that names a node it does not hold", () => {
    const picture = readVaultMapSummary({ ...SUMMARY, edges: pack([0, 1, 0, 99]), labels: [[99, "x"], [1, "ok"]] })!;
    expect(picture.edges).toEqual([[0, 1]]);
    expect(picture.treeEdgeCount).toBe(1);
    expect([...picture.labels.entries()]).toEqual([[1, "ok"]]);
  });
});
