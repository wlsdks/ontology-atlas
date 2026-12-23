/** How long a request waits for the Flat map to stand: a screen away, or another view, takes a moment. */
const WAITS_MS = 15_000;

let askedAt: number | null = null;
const listeners = new Set<() => void>();

/** Asks the map to draw its concepts again in the order they were made, once Flat is on screen. */
export function requestGrowthReplay(): void {
  askedAt = performance.now();
  for (const listener of [...listeners]) listener();
}

/** Whether a request still waits; one nobody could play in time is dropped, so no later map surprises. */
export function growthReplayWaits(): boolean {
  if (askedAt !== null && performance.now() - askedAt > WAITS_MS) askedAt = null;
  return askedAt !== null;
}

export function takeGrowthReplayRequest(): void {
  askedAt = null;
}

export function subscribeGrowthReplayRequest(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
