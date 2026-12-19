import type { BodyGraph } from "./body-graph";

/** At this size one iteration over every pair stays well inside a frame's 4 ms of work. */
export const MAX_RELAXED_BODIES = 512;

export interface BoundedScope {
  /**
   * Cuts `asked` (body numbers, the first `count`) in place to the `MAX_RELAXED_BODIES` nearest to
   * `centre` by edges, ties by id, and returns how many stay. The order asked is kept, because float
   * sums depend on it. Bodies no path reaches come last.
   */
  cut: (asked: Int32Array, count: number, centre: number) => number;
}

/** O(bodies + edges) a cut, over arrays made once. */
export function createBoundedScope({ firstNeighbour, neighbours, idRank }: BodyGraph): BoundedScope {
  const bodies = idRank.length;
  const queue = new Int32Array(bodies);
  const ranks = new Int32Array(bodies);
  const bodyAtRank = new Int32Array(bodies);
  for (let body = 0; body < bodies; body += 1) bodyAtRank[idRank[body]] = body;
  // A mark holds only while it equals this cut's stamp, so nothing is cleared between cuts.
  const askedAt = new Int32Array(bodies);
  const reachedAt = new Int32Array(bodies);
  const keptAt = new Int32Array(bodies);
  let stamp = 0;

  /** Keeps the `room` first by id of the waiting ranks; returns how many that was. */
  const keepFirst = (waiting: number, room: number): number => {
    if (waiting > room) ranks.subarray(0, waiting).sort();
    const kept = Math.min(waiting, room);
    for (let at = 0; at < kept; at += 1) keptAt[bodyAtRank[ranks[at]]] = stamp;
    return kept;
  };

  return {
    cut(asked, count, centre) {
      if (count <= MAX_RELAXED_BODIES) return count;
      stamp += 1;
      for (let at = 0; at < count; at += 1) askedAt[asked[at]] = stamp;
      let room = MAX_RELAXED_BODIES;
      queue[0] = centre;
      reachedAt[centre] = stamp;
      let levelStart = 0;
      let levelEnd = 1;
      while (room > 0 && levelStart < levelEnd) {
        let waiting = 0;
        let queued = levelEnd;
        for (let at = levelStart; at < levelEnd; at += 1) {
          const body = queue[at];
          if (askedAt[body] === stamp) ranks[waiting++] = idRank[body];
          for (let next = firstNeighbour[body]; next < firstNeighbour[body + 1]; next += 1) {
            const other = neighbours[next];
            if (reachedAt[other] === stamp) continue;
            reachedAt[other] = stamp;
            queue[queued++] = other;
          }
        }
        room -= keepFirst(waiting, room);
        levelStart = levelEnd;
        levelEnd = queued;
      }
      if (room > 0) {
        let waiting = 0;
        for (let at = 0; at < count; at += 1) if (reachedAt[asked[at]] !== stamp) ranks[waiting++] = idRank[asked[at]];
        keepFirst(waiting, room);
      }
      let kept = 0;
      for (let at = 0; at < count; at += 1) if (keptAt[asked[at]] === stamp) asked[kept++] = asked[at];
      return kept;
    },
  };
}
