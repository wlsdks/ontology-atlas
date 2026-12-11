/**
 * Always-on comets: the pure phase-advance model (the tail is drawn by `render/traces.ts`). It
 * knows nothing of a clock; progress arrives as an argument. Under reduced motion the phase
 * advance is skipped.
 */

/**
 * Deterministic seed in [0,1) from an edge's two endpoint ids, so always-on comets flow out of step
 * instead of reading as one wave crossing every edge.
 */
export function fireflySeed(sourceId: string, targetId: string): number {
  const s = `${sourceId} ${targetId}`;
  let hash = 0;
  for (let i = 0; i < s.length; i += 1) hash = (hash * 31 + s.charCodeAt(i)) | 0;
  return (Math.abs(hash) % 1000) / 1000;
}

/** Advances the phase one step, wrapping into [0,1); negative speeds included. */
export function advanceParticlePhase(t: number, dt: number, speed: number): number {
  const next = (t + dt * speed) % 1;
  return next < 0 ? next + 1 : next;
}

export interface ParticleEdge {
  kind: "contains" | "depends";
  /** Phase 0..1 — advanced in place. */
  t: number;
  sourceId: string;
  targetId: string;
}

/** Normalises an edge's endpoint ids into a set/map key, in the same order `fireflySeed` uses. */
export function edgePairKey(sourceId: string, targetId: string): string {
  return `${sourceId} ${targetId}`;
}

/** An edge's endpoints never change, and a world build replaces edges rather than mutating them. */
interface EdgePairRef {
  sourceId: string;
  targetId: string;
}
const pairMetaCache = new WeakMap<EdgePairRef, { seed: number; key: string }>();

/** This edge object's (seed, key), computed once per object; identical to `fireflySeed`/`edgePairKey`. */
export function edgePairMeta(edge: EdgePairRef): { seed: number; key: string } {
  let meta = pairMetaCache.get(edge);
  if (meta === undefined) {
    meta = { seed: fireflySeed(edge.sourceId, edge.targetId), key: edgePairKey(edge.sourceId, edge.targetId) };
    pairMetaCache.set(edge, meta);
  }
  return meta;
}

/**
 * Cap on comets over the selection's incident `contains` edges, and on the always-on `depends` comets:
 * a 90-child domain would otherwise light an unreadable mass of particles.
 */
export const EGO_CONTAINS_COMET_LIMIT = 24;

/** `order[rank]` is an edge index; `rankOf[edgeIndex]` is its rank. */
interface CometRanking {
  order: Uint32Array;
  rankOf: Uint32Array;
}
const rankingCache = new WeakMap<readonly EdgePairRef[], CometRanking>();

/**
 * Comet rank order: ascending `fireflySeed`, ties by pair key, so it is deterministic with no RNG
 * state. Sorted once per edge list, O(E log E); the list is the key because a world build replaces
 * it and nothing reshapes it afterwards.
 */
function cometRanking(edges: readonly EdgePairRef[]): CometRanking {
  let ranking = rankingCache.get(edges);
  if (ranking === undefined) {
    const metas = edges.map(edgePairMeta);
    const order = Uint32Array.from(metas.keys()).sort((a, b) => {
      const seedDiff = metas[a].seed - metas[b].seed;
      if (seedDiff !== 0) return seedDiff;
      return metas[a].key < metas[b].key ? -1 : metas[a].key > metas[b].key ? 1 : 0;
    });
    const rankOf = new Uint32Array(order.length);
    for (let rank = 0; rank < order.length; rank += 1) rankOf[order[rank]] = rank;
    ranking = { order, rankOf };
    rankingCache.set(edges, ranking);
  }
  return ranking;
}

/**
 * The pair keys of the first `limit` edges in rank order that `isCandidate` accepts, written into
 * `into`. It walks the cached ranking and stops at the cap: no sort and no allocation per frame,
 * O(E) only when fewer than `limit` edges qualify.
 */
export function selectAmbientDependsComets(
  edges: readonly EdgePairRef[],
  isCandidate: (edgeIndex: number) => boolean,
  into: Set<string>,
  limit: number = EGO_CONTAINS_COMET_LIMIT,
): ReadonlySet<string> {
  into.clear();
  const { order } = cometRanking(edges);
  let taken = 0;
  for (let rank = 0; rank < order.length && taken < limit; rank += 1) {
    const index = order[rank];
    if (!isCandidate(index)) continue;
    into.add(edgePairMeta(edges[index]).key);
    taken += 1;
  }
  return into;
}

export interface EgoContainsComets<E extends EdgePairRef = EdgePairRef> {
  keys: ReadonlySet<string>;
  edges: ReadonlySet<E>;
}

const egoCometCache = new WeakMap<
  readonly EdgePairRef[],
  { incidentIndices: readonly number[] | undefined; limit: number; comets: EgoContainsComets }
>();

/**
 * The focused node's incident `contains` edges in rank order, first `limit`. A self-loop appears twice
 * in a row in `incidentIndices`. Cached per edge list and entry, as physics and draw ask every frame.
 */
export function selectEgoContainsComets<E extends EdgePairRef & { kind: string }>(
  edges: readonly E[],
  incidentIndices: readonly number[] | undefined,
  limit: number = EGO_CONTAINS_COMET_LIMIT,
): EgoContainsComets<E> {
  const cached = egoCometCache.get(edges);
  if (cached !== undefined && cached.incidentIndices === incidentIndices && cached.limit === limit) {
    return cached.comets as EgoContainsComets<E>;
  }
  const { rankOf } = cometRanking(edges);
  const incident: number[] = [];
  let previous = -1;
  for (const index of incidentIndices ?? []) {
    if (index !== previous && edges[index].kind === "contains") incident.push(index);
    previous = index;
  }
  incident.sort((a, b) => rankOf[a] - rankOf[b]);
  const keys = new Set(incident.slice(0, Math.max(0, limit)).map((index) => edgePairMeta(edges[index]).key));
  const cometEdges = new Set(incident.filter((index) => keys.has(edgePairMeta(edges[index]).key)).map((index) => edges[index]));
  const comets = { keys, edges: cometEdges };
  egoCometCache.set(edges, { incidentIndices, limit, comets });
  return comets;
}

/** Advances every depends edge's phase in place, nothing under reduced motion; `contains` edges stay still unless `isEgoContainsEligible` accepts them. */
export function updateParticles<E extends ParticleEdge>(
  edges: readonly E[],
  dt: number,
  reducedMotion: boolean,
  speedOf: (edge: E) => number,
  isEgoContainsEligible: (edge: E) => boolean = () => false,
): void {
  if (reducedMotion) return;
  for (const edge of edges) {
    if (edge.kind !== "depends" && !(edge.kind === "contains" && isEgoContainsEligible(edge))) continue;
    edge.t = advanceParticlePhase(edge.t, dt, speedOf(edge));
  }
}
