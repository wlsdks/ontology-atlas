import { describe, expect, it } from "vitest";

import { mapModelOf } from "@/tests/helpers/map-model";
import type { MapConcept } from "@/shared/lib/open-vault/view-layout/map-graph";
import { mapChangeOf, type DrawnMark } from "./map-change";

const MARK: DrawnMark = { x: 3, y: 4, r: 5, name: [] };

function world(ids: readonly string[], relations: readonly [string, string][] = []) {
  const nodes = ids.map((id) => ({ id, kind: id.split(":")[0]!, x: 0, y: 0 }));
  const contains = ids.flatMap((id): [string, string][] => (id.startsWith("capability:") ? [["domain:d", id]] : id.startsWith("element:") ? [["capability:a", id]] : []));
  return {
    nodes, nodeById: new Map(nodes.map((node) => [node.id, node])),
    edges: [
      ...contains.map(([sourceId, targetId]) => ({ sourceId, targetId, kind: "contains" as const, relationType: "contains" })),
      ...relations.map(([sourceId, targetId]) => ({ sourceId, targetId, kind: "depends" as const, relationType: "depends_on" })),
    ],
  };
}
const modelOf = ({ nodes, edges }: ReturnType<typeof world>) => mapModelOf(
  nodes.map(({ id, kind }) => ({ id, label: id, kind: kind as MapConcept["kind"] })),
  edges.map(({ sourceId, targetId, relationType }) => ({ source: sourceId, target: targetId, relationType })),
);

describe("what a save brought to an open map", () => {
  const before = world(["domain:d", "capability:a", "capability:b"], [["capability:a", "capability:b"]]);

  it("names each new concept with what holds it, a holder before what it holds", () => {
    const after = world(["element:e", "capability:c", "domain:d", "capability:a", "capability:b"], [["capability:a", "capability:b"]]);
    expect(mapChangeOf(before, after, modelOf(after), () => MARK)).toEqual({
      born: [{ id: "capability:c", owner: "domain:d" }, { id: "element:e", owner: "capability:a" }], related: [], removed: [], unrelated: [],
    });
  });

  it("names a new relation by its two ends, and no containment", () => {
    const after = world(["domain:d", "capability:a", "capability:b", "capability:c"], [["capability:a", "capability:b"], ["capability:c", "capability:a"]]);
    expect(mapChangeOf(before, after, modelOf(after), () => MARK).related).toMatchObject([{ from: "capability:c", to: "capability:a" }]);
  });

  it("keeps where a removed concept was drawn, and says nothing of the relation that went with it", () => {
    const after = world(["domain:d", "capability:a"]);
    expect(mapChangeOf(before, after, modelOf(after), () => MARK)).toEqual({ born: [], related: [], removed: [{ id: "capability:b", ...MARK }], unrelated: [] });
  });

  it("leaves nothing behind for a removed concept the map did not draw", () => {
    const after = world(["domain:d", "capability:a"]);
    expect(mapChangeOf(before, after, modelOf(after), () => null).removed).toEqual([]);
  });

  it("names a relation that went while both its ends stayed", () => {
    const after = world(["domain:d", "capability:a", "capability:b"]);
    expect(mapChangeOf(before, after, modelOf(after), () => MARK).unrelated).toMatchObject([{ from: "capability:a", to: "capability:b" }]);
  });
});
