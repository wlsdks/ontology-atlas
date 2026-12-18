/** What a change to the focus reaches: every concept that depends on it, directly or through others. */
export interface NeuralImpact {
  focusId: string;
  /** Concept id → its fewest dependency hops from the focus; the focus itself is absent. */
  distance: ReadonlyMap<string, number>;
  /** `countAt[d - 1]` concepts lie at distance d. */
  countAt: readonly number[];
  /** The farthest distance, 0 when nothing depends on the focus. */
  hops: number;
}

/** The impact Rust answered as one list of concepts per hop (`dependentsInOpenVault`). O(impact). */
export function impactOfDependents(focusId: string, dependents: readonly (readonly string[])[]): NeuralImpact {
  const distance = new Map<string, number>();
  dependents.forEach((hop, at) => hop.forEach((id) => distance.set(id, at + 1)));
  return { focusId, distance, countAt: dependents.map((hop) => hop.length), hops: dependents.length };
}

/** Each node index's distance in the impact: 0 the focus, −1 outside it. O(nodes + impact). */
export function impactHopsByIndex(impact: NeuralImpact, indexOf: ReadonlyMap<string, number>, nodeCount: number): Int32Array {
  const hopOf = new Int32Array(nodeCount).fill(-1);
  const focusIndex = indexOf.get(impact.focusId);
  if (focusIndex !== undefined) hopOf[focusIndex] = 0;
  for (const [id, distance] of impact.distance) {
    const i = indexOf.get(id);
    if (i !== undefined) hopOf[i] = distance;
  }
  return hopOf;
}

/**
 * The change crosses a dependency one hop outward when its target is at distance d and its source at
 * d + 1, from `impactHopsByIndex`; −1 is outside the impact.
 */
export function isOutwardHop(targetHop: number, sourceHop: number): boolean {
  return targetHop >= 0 && sourceHop === targetHop + 1;
}

/** One hop's travel: `hopMs`, shortened equally when the whole spread would outlast `wholeMs`. */
export function neuralSpreadHopMs(hops: number, hopMs: number, wholeMs: number): number {
  return hops * hopMs > wholeMs ? wholeMs / hops : hopMs;
}

/**
 * How many hops the spread has travelled, 0..`hops`: hop k runs on (k − 1, k] and starts as hop
 * k − 1 arrives. Complete at once under reduced motion.
 */
export function neuralSpreadAt(nowMs: number, startMs: number, hops: number, hopMs: number, reducedMotion: boolean): number {
  if (reducedMotion || hopMs <= 0) return hops;
  return Math.min(hops, Math.max(0, (nowMs - startMs) / hopMs));
}
