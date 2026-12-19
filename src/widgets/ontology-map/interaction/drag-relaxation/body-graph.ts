/** The concepts of one map as numbered bodies, and who is tied to whom, in flat arrays. */

export interface ForceSeedNode {
  id: string;
  x: number;
  y: number;
}

export interface ForceEdgeInput {
  source: string;
  target: string;
}

export interface BodyGraph {
  ids: readonly string[];
  bodyOf: ReadonlyMap<string, number>;
  /** Body `b`'s neighbours are `neighbours[firstNeighbour[b]]` up to `firstNeighbour[b + 1]`, each once. */
  firstNeighbour: Int32Array;
  neighbours: Int32Array;
  /** Where each body stands when the ids are sorted by code unit. */
  idRank: Int32Array;
}

/**
 * A repeated id, a concept whose place is no number, an edge to an unknown concept, an edge to itself
 * and a repeated pair count for nothing. O(n log n + e).
 */
export function createBodyGraph(seeds: readonly ForceSeedNode[], edges: readonly ForceEdgeInput[]): BodyGraph {
  const bodyOf = new Map<string, number>();
  const ids: string[] = [];
  for (const { id, x, y } of seeds) {
    if (bodyOf.has(id) || !Number.isFinite(x) || !Number.isFinite(y)) continue;
    bodyOf.set(id, ids.length);
    ids.push(id);
  }
  return { ids, bodyOf, ...neighbourLists(bodyOf, edges), idRank: ranksOf(ids) };
}

function neighbourLists(bodyOf: ReadonlyMap<string, number>, edges: readonly ForceEdgeInput[]): Pick<BodyGraph, "firstNeighbour" | "neighbours"> {
  const ends = new Int32Array(edges.length * 2);
  const fill = new Int32Array(bodyOf.size + 1);
  let kept = 0;
  for (const { source, target } of edges) {
    const a = bodyOf.get(source);
    const b = bodyOf.get(target);
    if (a === undefined || b === undefined || a === b) continue;
    ends[kept] = a;
    ends[kept + 1] = b;
    kept += 2;
    fill[a] += 1;
    fill[b] += 1;
  }
  let start = 0;
  for (let body = 0; body < fill.length; body += 1) {
    const count = fill[body];
    fill[body] = start;
    start += count;
  }
  const listed = new Int32Array(kept);
  const from = fill.slice();
  for (let at = 0; at < kept; at += 2) {
    const a = ends[at];
    const b = ends[at + 1];
    listed[fill[a]++] = b;
    listed[fill[b]++] = a;
  }
  return withoutRepeats(from, listed);
}

/** Closes each list over its repeated neighbours, in place. */
function withoutRepeats(firstNeighbour: Int32Array, neighbours: Int32Array): Pick<BodyGraph, "firstNeighbour" | "neighbours"> {
  const bodies = firstNeighbour.length - 1;
  const seenBy = new Int32Array(bodies).fill(-1);
  let write = 0;
  let read = 0;
  for (let body = 0; body < bodies; body += 1) {
    const end = firstNeighbour[body + 1];
    firstNeighbour[body] = write;
    for (; read < end; read += 1) {
      const other = neighbours[read];
      if (seenBy[other] === body) continue;
      seenBy[other] = body;
      neighbours[write] = other;
      write += 1;
    }
  }
  firstNeighbour[bodies] = write;
  return { firstNeighbour, neighbours };
}

function ranksOf(ids: readonly string[]): Int32Array {
  const sorted = ids.map((_, body) => body).sort((a, b) => (ids[a] < ids[b] ? -1 : 1));
  const ranks = new Int32Array(ids.length);
  sorted.forEach((body, rank) => {
    ranks[body] = rank;
  });
  return ranks;
}
