/**
 * Relaxes the neighbourhood of a dragged node so it moves like a force graph while the hand holds
 * it. Positions live in typed arrays and relations in one adjacency list, both built once per
 * world; a tick allocates nothing. Deterministic for equal seeds, relations,
 * scopes and iteration counts: every sum runs in index order.
 *
 * Force model, overdamped (a step is the force divided by the body's mass, no velocity is kept):
 * - every pair of relaxed bodies repels with REPULSION · m_a · m_b / distance;
 * - every relation between two relaxed bodies pulls both ends together with ATTRACTION · distance;
 * - every relaxed body falls toward the relaxed set's centre with constant GRAVITY · m;
 * where a body's mass m is 1 plus its relations inside the relaxed set, so a hub moves least.
 */

export interface DragSeed {
  id: string;
  x: number;
  y: number;
}

export interface DragRelation {
  source: string;
  target: string;
}

interface DragPosition {
  x: number;
  y: number;
}

export interface DragRelaxation {
  /**
   * Relaxes at most MAX_RELAXED_BODIES of `restrictToIds` (all bodies when omitted), in their
   * order, for at most MAX_ITERATIONS_PER_TICK iterations; the pinned body, when inside the set,
   * always takes the first place. Only relations between relaxed bodies pull; nothing outside
   * the relaxed bodies moves. O(iterations · k² + relations of the k bodies).
   */
  tick(iterations: number, restrictToIds?: ReadonlySet<string> | null): void;
  /**
   * A fresh Map each call; `only` narrows it to those ids (unknown ids are skipped). Omitted
   * ids are not written back, so a caller that relies on this call to reset a per-frame
   * displacement must pass a wider set.
   */
  positions(only?: ReadonlySet<string> | null): Map<string, DragPosition>;
  /** Held fixed across ticks until `clearPin`. */
  pin(id: string, x: number, y: number): void;
  /** 1:1, no easing. */
  movePin(x: number, y: number): void;
  clearPin(): void;
  pinnedId(): string | null;
  hasNode(id: string): boolean;
}

/** What the ticks have done so far; the cap on it is the drag's per-frame cost gate. */
export interface DragRelaxationWork {
  pairEvaluations: number;
}

/** The caller orders its set dragged node, 1-hop, 2-hop: the cap keeps the nearest in hops, in the caller's order. */
export const MAX_RELAXED_BODIES = 512;
/** With the body cap: at most 3 · 512 · 511 / 2 = 392,448 pair evaluations a tick, one tick a frame. */
const MAX_ITERATIONS_PER_TICK = 3;

const REPULSION = 40;
const ATTRACTION = 1;
const GRAVITY = 0.5;
/**
 * A slow creep: the neighbour tug carries the visible follow, this only un-piles the neighbourhood.
 * Measured to keep the drag's present feel: about 0.1 px a frame on a 144-concept hub fixture.
 */
const STEP_PER_FORCE = 0.003;
const MAX_STEP_PX = 0.07;
/** Closer than this, two bodies count as coincident and part along a fixed direction. */
const MIN_DISTANCE_PX = 0.1;
const MIN_DISTANCE_SQUARED = MIN_DISTANCE_PX * MIN_DISTANCE_PX;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

interface RelationList {
  offsets: Int32Array;
  neighbours: Int32Array;
}

/** Undirected, without self-relations, duplicates or unknown ends. O(n + relations log degree). */
function buildRelationList(slotById: ReadonlyMap<string, number>, relations: readonly DragRelation[]): RelationList {
  const count = slotById.size;
  const lists: number[][] = Array.from({ length: count }, () => []);
  const seen = new Set<string>();
  for (const relation of relations) {
    const a = slotById.get(relation.source);
    const b = slotById.get(relation.target);
    if (a === undefined || b === undefined || a === b) continue;
    const key = a < b ? `${a}:${b}` : `${b}:${a}`;
    if (seen.has(key)) continue;
    seen.add(key);
    lists[a].push(b);
    lists[b].push(a);
  }
  const offsets = new Int32Array(count + 1);
  for (let slot = 0; slot < count; slot += 1) offsets[slot + 1] = offsets[slot] + lists[slot].length;
  const neighbours = new Int32Array(offsets[count]);
  for (let slot = 0; slot < count; slot += 1) {
    lists[slot].sort((left, right) => left - right);
    neighbours.set(lists[slot], offsets[slot]);
  }
  return { offsets, neighbours };
}

export function createDragRelaxation(
  seeds: readonly DragSeed[],
  relations: readonly DragRelation[],
  work?: DragRelaxationWork,
): DragRelaxation {
  // The first seed of an id wins; a later duplicate is ignored.
  const slotById = new Map<string, number>();
  const ids: string[] = [];
  const firstSeeds: DragSeed[] = [];
  for (const seed of seeds) {
    if (slotById.has(seed.id)) continue;
    slotById.set(seed.id, ids.length);
    ids.push(seed.id);
    firstSeeds.push(seed);
  }
  const count = ids.length;
  const xs = Float64Array.from(firstSeeds, seed => seed.x);
  const ys = Float64Array.from(firstSeeds, seed => seed.y);
  const { offsets, neighbours } = buildRelationList(slotById, relations);

  // Tick scratch, allocated here once: O(min(n, MAX_RELAXED_BODIES) + relations).
  const capacity = Math.min(count, MAX_RELAXED_BODIES);
  const relaxed = new Int32Array(capacity);
  const mass = new Float64Array(capacity);
  const forceX = new Float64Array(capacity);
  const forceY = new Float64Array(capacity);
  /** World slot to relaxed index, -1 outside; reset after every tick. */
  const relaxedIndexOf = new Int32Array(count).fill(-1);
  /** Relaxed-index pairs, two entries a relation; `neighbours` already holds two per relation. */
  const pulls = new Int32Array(neighbours.length);
  let pullEntries = 0;
  let relaxedCount = 0;

  let pinSlot = -1;

  const admit = (slot: number) => {
    if (relaxedIndexOf[slot] !== -1 || !Number.isFinite(xs[slot]) || !Number.isFinite(ys[slot])) return;
    relaxedIndexOf[slot] = relaxedCount;
    relaxed[relaxedCount] = slot;
    relaxedCount += 1;
  };

  // `forEach` with one callback made here: a `for…of` would allocate an iterator every tick.
  const admitId = (id: string) => {
    if (relaxedCount === capacity) return;
    const slot = slotById.get(id);
    if (slot !== undefined) admit(slot);
  };

  const gatherRelaxed = (restrictToIds: ReadonlySet<string> | null | undefined) => {
    relaxedCount = 0;
    if (pinSlot !== -1 && (!restrictToIds || restrictToIds.has(ids[pinSlot]))) admit(pinSlot);
    if (restrictToIds) restrictToIds.forEach(admitId);
    else for (let slot = 0; slot < count && relaxedCount < capacity; slot += 1) admit(slot);
  };

  /** Relations with both ends relaxed, as relaxed-index pairs; sets each body's mass. */
  const gatherPulls = (size: number) => {
    pullEntries = 0;
    for (let a = 0; a < size; a += 1) mass[a] = 1;
    for (let a = 0; a < size; a += 1) {
      const slot = relaxed[a];
      for (let edge = offsets[slot]; edge < offsets[slot + 1]; edge += 1) {
        const b = relaxedIndexOf[neighbours[edge]];
        if (b === -1) continue;
        mass[a] += 1;
        if (a < b) {
          pulls[pullEntries] = a;
          pulls[pullEntries + 1] = b;
          pullEntries += 2;
        }
      }
    }
  };

  const repel = (size: number) => {
    let evaluated = 0;
    for (let a = 0; a < size; a += 1) {
      const slotA = relaxed[a];
      for (let b = a + 1; b < size; b += 1) {
        evaluated += 1;
        const slotB = relaxed[b];
        let dx = xs[slotA] - xs[slotB];
        let dy = ys[slotA] - ys[slotB];
        // Squared distance keeps the k² loop to one division and no square root a pair.
        let distanceSquared = dx * dx + dy * dy;
        if (distanceSquared < MIN_DISTANCE_SQUARED) {
          const angle = (slotA * GOLDEN_ANGLE + slotB) % (2 * Math.PI);
          dx = Math.cos(angle) * MIN_DISTANCE_PX;
          dy = Math.sin(angle) * MIN_DISTANCE_PX;
          distanceSquared = MIN_DISTANCE_SQUARED;
        }
        // Magnitude REPULSION·m_a·m_b/d along the unit vector (dx, dy)/d.
        const scale = (REPULSION * mass[a] * mass[b]) / distanceSquared;
        forceX[a] += dx * scale;
        forceY[a] += dy * scale;
        forceX[b] -= dx * scale;
        forceY[b] -= dy * scale;
      }
    }
    if (work) work.pairEvaluations += evaluated;
  };

  const attract = () => {
    for (let index = 0; index < pullEntries; index += 2) {
      const a = pulls[index];
      const b = pulls[index + 1];
      const dx = (xs[relaxed[b]] - xs[relaxed[a]]) * ATTRACTION;
      const dy = (ys[relaxed[b]] - ys[relaxed[a]]) * ATTRACTION;
      forceX[a] += dx;
      forceY[a] += dy;
      forceX[b] -= dx;
      forceY[b] -= dy;
    }
  };

  const fallToCentre = (size: number) => {
    let centreX = 0;
    let centreY = 0;
    for (let a = 0; a < size; a += 1) {
      centreX += xs[relaxed[a]];
      centreY += ys[relaxed[a]];
    }
    centreX /= size;
    centreY /= size;
    for (let a = 0; a < size; a += 1) {
      const dx = centreX - xs[relaxed[a]];
      const dy = centreY - ys[relaxed[a]];
      const distance = Math.hypot(dx, dy);
      if (distance < MIN_DISTANCE_PX) continue;
      forceX[a] += (dx / distance) * GRAVITY * mass[a];
      forceY[a] += (dy / distance) * GRAVITY * mass[a];
    }
  };

  const step = (size: number) => {
    for (let a = 0; a < size; a += 1) {
      const slot = relaxed[a];
      if (slot === pinSlot) continue;
      let dx = (forceX[a] * STEP_PER_FORCE) / mass[a];
      let dy = (forceY[a] * STEP_PER_FORCE) / mass[a];
      const length = Math.hypot(dx, dy);
      if (length > MAX_STEP_PX) {
        dx *= MAX_STEP_PX / length;
        dy *= MAX_STEP_PX / length;
      }
      xs[slot] += dx;
      ys[slot] += dy;
    }
  };

  return {
    tick(iterations: number, restrictToIds?: ReadonlySet<string> | null) {
      const rounds = Math.min(Math.floor(iterations), MAX_ITERATIONS_PER_TICK);
      if (!(rounds > 0) || count === 0) return;
      gatherRelaxed(restrictToIds);
      const size = relaxedCount;
      gatherPulls(size);
      for (let round = 0; round < rounds && size > 0; round += 1) {
        forceX.fill(0, 0, size);
        forceY.fill(0, 0, size);
        repel(size);
        attract();
        fallToCentre(size);
        step(size);
      }
      for (let a = 0; a < size; a += 1) relaxedIndexOf[relaxed[a]] = -1;
    },
    positions(only?: ReadonlySet<string> | null) {
      const map = new Map<string, DragPosition>();
      const put = (slot: number) => {
        if (Number.isFinite(xs[slot]) && Number.isFinite(ys[slot])) map.set(ids[slot], { x: xs[slot], y: ys[slot] });
      };
      if (only) {
        for (const id of only) {
          const slot = slotById.get(id);
          if (slot !== undefined) put(slot);
        }
      } else {
        for (let slot = 0; slot < count; slot += 1) put(slot);
      }
      return map;
    },
    pin(id: string, x: number, y: number) {
      const slot = slotById.get(id);
      if (slot === undefined) return;
      pinSlot = slot;
      xs[slot] = x;
      ys[slot] = y;
    },
    movePin(x: number, y: number) {
      if (pinSlot === -1) return;
      xs[pinSlot] = x;
      ys[pinSlot] = y;
    },
    clearPin() {
      pinSlot = -1;
    },
    pinnedId() {
      return pinSlot === -1 ? null : ids[pinSlot];
    },
    hasNode(id: string) {
      return slotById.has(id);
    },
  };
}
