import { askHexLayout } from "@/shared/lib/open-vault/view-layout/view-layout-client";
import type { HexLayoutReply, HexPlacementRecord, HexReplyTile } from "@/shared/lib/open-vault/view-layout/hex-layout-wire";
import type { DialModel } from "../../dial/dial-shapes";
import type { MapNodes } from "../map-model";
import type { HexBoard, HexTile } from "./hex-board-shapes";
import { hexKey } from "./hex-grid";

/** The board a reply describes, for the nodes it was asked with. O(concepts + lattice). */
export function readHexBoard(nodes: MapNodes, reply: HexLayoutReply): HexBoard {
  const idOf = (concept: number) => nodes[concept]!.id;
  const labels = new Map(nodes.map((node) => [node.id, node.label] as const));
  const domainIdOf = (tile: HexReplyTile) => (tile.domain < 0 ? null : idOf(reply.tiles[tile.domain]!.concept));
  const tiles = reply.tiles.map((tile): HexTile => {
    const id = idOf(tile.concept);
    return {
      id,
      kind: tile.kind,
      name: labels.get(id) ?? id,
      q: tile.q,
      r: tile.r,
      x: tile.x,
      y: tile.y,
      domainId: domainIdOf(tile),
      elementCount: tile.elements.length,
      elementIds: Array.from(tile.elements, idOf),
      bucket: tile.bucket,
      ring: tile.ring,
    };
  });
  const tileIds = tiles.map((tile) => tile.id);
  const { terminalsOf, ...lattice } = reply.lattice;
  return {
    layout: {
      project: tiles.find((tile) => tile.kind === "project") ?? null,
      domains: tiles.filter((tile) => tile.kind === "domain"),
      capabilities: tiles.filter((tile) => tile.kind === "capability"),
      tiles,
      byId: new Map(tiles.map((tile) => [tile.id, tile] as const)),
      occupied: new Map(tiles.map((tile) => [hexKey(tile.q, tile.r), tile.id] as const)),
      regions: reply.regions.map(({ domain, firstCapability, capabilityTiles, capabilityCount, elementCount }) => {
        const capabilities = tiles.slice(firstCapability, firstCapability + capabilityTiles);
        return {
          domainId: tileIds[domain]!,
          cells: [tiles[domain]!, ...capabilities].map(({ q, r }) => [q, r] as const),
          capabilityIds: capabilities.map((tile) => tile.id),
          capabilityCount,
          elementCount,
        };
      }),
      dependencies: reply.dependencies.map(({ from, to }) => ({ from: tileIds[from]!, to: tileIds[to]! })),
      canals: reply.canals.map(({ from, to, count, twoWay }) => ({ fromDomain: tileIds[from]!, toDomain: tileIds[to]!, count, twoWay })),
      unplacedIds: new Set(Array.from(reply.unplaced, idOf)),
      bounds: reply.bounds,
      reg: reply.record.reg,
      reflowed: reply.reflowed,
      record: reply.record,
    },
    lattice: { ...lattice, tileIds, terminalsOf: new Map(tileIds.map((id, at) => [id, terminalsOf[at]!] as const)) },
  };
}

/**
 * The board Rust lays out for the graph `model` was made of. `kept` is the placement to honour: a concept it holds keeps
 * its cell, a new one is appended, and `aspect`, the first room's width over height, is read only
 * when there is none. Rejects as `askHexLayout` does.
 */
export async function askHexBoard(
  { about }: DialModel,
  { aspect, kept }: { aspect: number; kept: HexPlacementRecord | null },
): Promise<HexBoard> {
  return readHexBoard(about.graph.nodes, await askHexLayout(about, { aspect, kept }));
}
