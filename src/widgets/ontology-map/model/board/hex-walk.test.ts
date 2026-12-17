import { describe, expect, it } from "vitest";
import { layOutHexBoard } from "../../../../../tests/helpers/view-layouts";
import { dogfoodGraph } from "./hex-graphs.fixture";
import { hexKey } from "./hex-grid";
import { hexNeighborInDirection } from "./hex-walk";

describe("hex board keyboard walk", () => {
  it("moves to the axial neighbour, and across the moat when there is none", () => {
    const { nodes, edges } = dogfoodGraph();
    const layout = layOutHexBoard(nodes, edges).layout;
    for (const t of layout.capabilities) {
      for (const dir of ["up", "down", "left", "right"] as const) {
        const next = hexNeighborInDirection(layout, t.id, dir);
        if (!next) continue;
        const n = layout.byId.get(next)!;
        if (dir === "up") expect(n.y).toBeLessThan(t.y);
        if (dir === "down") expect(n.y).toBeGreaterThan(t.y);
        if (dir === "left") expect(n.x).toBeLessThan(t.x);
        if (dir === "right") expect(n.x).toBeGreaterThan(t.x);
      }
    }
    const t = layout.capabilities.find((c) => layout.occupied.has(hexKey(c.q, c.r - 1)))!;
    expect(hexNeighborInDirection(layout, t.id, "up")).toBe(layout.occupied.get(hexKey(t.q, t.r - 1)));
    for (const dir of ["up", "down", "left", "right"] as const) expect(hexNeighborInDirection(layout, layout.project!.id, dir)).not.toBeNull();
  });
});
