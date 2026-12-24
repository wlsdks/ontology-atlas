import { ownerOf } from "../../dial/dial-model";
import type { Box, DialModel, Point } from "../../dial/dial-shapes";

/** What one save brought to an open map and took from it, as the map draws it. */
export interface MapChange {
  /** The new concepts, a holder before what it holds. */
  born: readonly { id: string; owner: string | null }[];
  related: readonly Relation[];
  removed: readonly RemovedConcept[];
  /** Relations that went while both their ends stayed. */
  unrelated: readonly Relation[];
}

export interface Relation { key: string; from: string; to: string }

/** A mark as a frame drew it: its place on the map, its radius in px, and the lines of its name about its centre. */
export interface DrawnMark { x: number; y: number; r: number; name: readonly DrawnLabel[] }
export interface DrawnLabel { text: string; font: string; align: CanvasTextAlign; dx: number; dy: number; box: Box }

export interface RemovedConcept extends DrawnMark { id: string }

interface DrawnWorld {
  nodes: readonly { id: string; kind: string }[];
  nodeById: ReadonlyMap<string, Point>;
  edges: readonly { sourceId: string; targetId: string; kind: "contains" | "depends"; relationType: string }[];
}

const RANKS = ["project", "domain", "capability", "element"];

function relationsOf(world: DrawnWorld): Map<string, Relation> {
  const relations = new Map<string, Relation>();
  for (const { sourceId, targetId, kind, relationType } of world.edges) {
    if (kind === "contains") continue;
    const key = `${sourceId}\0${relationType}\0${targetId}`;
    relations.set(key, { key, from: sourceId, to: targetId });
  }
  return relations;
}

/**
 * What changed between the world on screen and the one that replaces it. `drawnAs` gives a concept's
 * mark as the last frame drew it: one it did not draw leaves nothing behind. O(concepts + relations).
 */
export function mapChangeOf(before: DrawnWorld, after: DrawnWorld, model: DialModel, drawnAs: (id: string) => DrawnMark | null): MapChange {
  const born = after.nodes.filter(({ id }) => !before.nodeById.has(id))
    .toSorted((a, b) => RANKS.indexOf(a.kind) - RANKS.indexOf(b.kind))
    .map(({ id }) => ({ id, owner: ownerOf(model, id) }));
  const removed = before.nodes.flatMap(({ id }) => {
    const mark = after.nodeById.has(id) ? null : drawnAs(id);
    return mark ? [{ id, ...mark }] : [];
  });
  const [had, has] = [relationsOf(before), relationsOf(after)];
  return {
    born,
    related: [...has.values()].filter(({ key }) => !had.has(key)),
    removed,
    unrelated: [...had.values()].filter(({ key, from, to }) => !has.has(key) && after.nodeById.has(from) && after.nodeById.has(to)),
  };
}
