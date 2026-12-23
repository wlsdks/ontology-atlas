/** How long a request waits for the Flat map to stand: a screen away, or another view, takes a moment. */
const WAITS_MS = 15_000;

let asked: { folder: string | null; at: number } | null = null;
const listeners = new Set<() => void>();

/** Asks the map of `folder` to draw its concepts again in the order they were made, once Flat is on screen. */
export function requestGrowthReplay(folder: string | null): void {
  asked = { folder, at: performance.now() };
  for (const listener of [...listeners]) listener();
}

/** Whether a request for `folder` waits; one nobody could play in time is dropped, so no later map surprises. */
export function growthReplayWaits(folder: string | null): boolean {
  if (asked !== null && performance.now() - asked.at > WAITS_MS) asked = null;
  return asked !== null && folder !== null && asked.folder === folder;
}

/** The request is played, or the person stayed where they were instead of going to the map. */
export function dropGrowthReplayRequest(): void {
  asked = null;
}

export function subscribeGrowthReplayRequest(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
