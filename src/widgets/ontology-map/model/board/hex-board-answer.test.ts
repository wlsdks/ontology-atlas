import type { MapRelation } from "@/shared/lib/open-vault/view-layout/map-graph";
import { describe, expect, it } from "vitest";
import { layOutHexBoard } from "../../../../../tests/helpers/view-layouts";
import type { HexBoardLayout } from "./hex-board-shapes";
import { dogfoodGraph, syntheticGraph } from "./hex-graphs.fixture";
import { hexKey, HEX_NEIGHBORS } from "./hex-grid";

const cellsOf = (layout: HexBoardLayout) => new Map(layout.tiles.map((t) => [t.id, [t.q, t.r] as const]));
const contains = (source: string, target: string): MapRelation => ({ source, target, relationType: "contains" });

/** Which cell each concept gets is tested in Rust (`src-tauri/crates/map-layout/tests/hex_board.rs`). */
describe("the board read from a reply", () => {
  it("names every concept of the dogfood vault on its own cell, beside its region", () => {
    const { nodes, edges } = dogfoodGraph();
    const { layout } = layOutHexBoard(nodes, edges);
    const labels = new Map(nodes.map((n) => [n.id, n.label]));
    expect(layout.capabilities.map((t) => t.id).sort()).toEqual(nodes.filter((n) => n.kind === "capability").map((n) => n.id).sort());
    expect(layout.domains).toHaveLength(nodes.filter((n) => n.kind === "domain").length);
    expect(layout.project?.kind).toBe("project");
    for (const t of layout.tiles) {
      expect(t.name).toBe(labels.get(t.id));
      expect(layout.occupied.get(hexKey(t.q, t.r))).toBe(t.id);
      expect(layout.byId.get(t.id)).toBe(t);
    }
    expect(layout.occupied.size).toBe(layout.tiles.length);
    for (const region of layout.regions) {
      const keys = new Set(region.cells.map(([q, r]) => hexKey(q, r)));
      expect([...keys].map((key) => layout.occupied.get(key))).toEqual([region.domainId, ...region.capabilityIds]);
      for (const id of region.capabilityIds) expect(layout.byId.get(id)!.domainId).toBe(region.domainId);
      for (const [q, r] of region.cells.slice(1)) expect(HEX_NEIGHBORS.some(([dq, dr]) => keys.has(hexKey(q + dq, r + dr)))).toBe(true);
    }
    const crossing = layout.dependencies.filter((d) => layout.byId.get(d.from)!.domainId !== layout.byId.get(d.to)!.domainId).length;
    expect(crossing).toBeGreaterThan(0);
    expect(layout.canals.reduce((sum, canal) => sum + canal.count, 0)).toBe(crossing);
  });

  it("holds a capability's elements, and a domain's count of all it holds", () => {
    const { nodes, edges } = dogfoodGraph();
    const { layout } = layOutHexBoard(nodes, edges);
    const elements = new Set(nodes.filter((n) => n.kind === "element").map((n) => n.id));
    const held = layout.capabilities.filter((t) => t.elementCount > 0);
    expect(held.length).toBeGreaterThan(0);
    for (const t of held) {
      expect(t.elementIds).toHaveLength(t.elementCount);
      expect(t.elementIds.filter((id) => !elements.has(id))).toEqual([]);
    }
    for (const region of layout.regions) {
      const ofCapabilities = region.capabilityIds.reduce((sum, id) => sum + layout.byId.get(id)!.elementCount, 0);
      expect(region.elementCount).toBeGreaterThanOrEqual(ofCapabilities);
    }
  });

  it("gives a record that keeps every cell when it is handed back with a new capability", () => {
    const { nodes, edges } = dogfoodGraph();
    const { layout: first } = layOutHexBoard(nodes, edges, { aspect: 1.6 });
    const domain = first.regions[1]!.domainId;
    // An id that sorts first: a fresh layout would shift the whole region.
    const extra = { id: "capability:000-new", label: "New", kind: "capability" as const };
    const { layout: second } = layOutHexBoard([...nodes, extra], [...edges, contains(domain, extra.id)], { kept: first.record, aspect: 0.8 });
    const after = cellsOf(second);
    for (const [id, cell] of cellsOf(first)) expect(after.get(id), id).toEqual(cell);
    expect(second.byId.get(extra.id)!.domainId).toBe(domain);
    expect(second.reflowed).toBe(false);
  });

  it("remembers the hole a deleted capability left, though the request no longer names it", () => {
    const { nodes, edges } = dogfoodGraph();
    const { layout: first } = layOutHexBoard(nodes, edges);
    const gone = first.regions[0]!.capabilityIds[2]!;
    const { layout: without } = layOutHexBoard(
      nodes.filter((n) => n.id !== gone),
      edges.filter((e) => e.source !== gone && e.target !== gone),
      { kept: first.record },
    );
    expect(without.byId.has(gone)).toBe(false);
    expect(without.record.cells[gone]).toEqual(first.record.cells[gone]);
    expect(layOutHexBoard(nodes, edges, { kept: without.record }).layout.byId.get(gone)).toEqual(first.byId.get(gone));
  });

  it("says when an overflowing region re-seeded the board", () => {
    const { nodes, edges } = syntheticGraph(12, 3);
    const { layout: first } = layOutHexBoard(nodes, edges);
    const more = syntheticGraph(90, 3);
    const { layout: grown } = layOutHexBoard(more.nodes, more.edges, { kept: first.record });
    expect([first.reflowed, grown.reflowed]).toEqual([false, true]);
    expect(grown.reg).toBeGreaterThan(first.reg);
  });

  it("opens each terminal to its own tile alone, or to the two that share its seam", () => {
    const { nodes, edges } = dogfoodGraph();
    const { layout, lattice } = layOutHexBoard(nodes, edges);
    for (const [at, tile] of layout.tiles.entries()) {
      const terminals = lattice.terminalsOf.get(tile.id)!;
      expect(terminals).toHaveLength(6);
      for (const node of terminals) {
        expect(lattice.terminal[node]).toBe(1);
        expect([lattice.firstTile[node], lattice.secondTile[node]]).toContain(at);
        expect(Math.hypot(lattice.xs[node]! - tile.x, lattice.ys[node]! - tile.y)).toBeCloseTo(Math.sqrt(3) / 2);
      }
    }
  });

  it("is an empty board for a folder with no concept", () => {
    const { layout, lattice } = layOutHexBoard([], []);
    expect([layout.tiles, layout.regions, layout.canals, layout.project]).toEqual([[], [], [], null]);
    expect(lattice.xs).toHaveLength(0);
  });
});

describe("the six neighbours of a cell", () => {
  it("sit across the edge they are listed for, the order a tile's walls are drawn in", () => {
    HEX_NEIGHBORS.forEach(([dq, dr], i) => {
      const across = Math.atan2(Math.sqrt(3) * (dr + dq / 2), 1.5 * dq);
      const middle = ((i + 0.5) * Math.PI) / 3;
      expect(across).toBeCloseTo(Math.atan2(Math.sin(middle), Math.cos(middle)));
    });
  });
});
