/**
 * What the schedules of the open folder do, for Rust: their clock runs in this page, so with the window
 * closed Atlas has to know whether one runs and when to make the page again for the next.
 */
export interface PageSchedules {
  readonly runs: boolean;
  /** In milliseconds since 1970; `null` with none to come. */
  readonly nextAt: number | null;
}

const NONE: PageSchedules = { runs: false, nextAt: null };
let schedules = NONE;
const listeners = new Set<() => void>();

export const pageSchedules = (): PageSchedules => schedules;

export function setPageSchedules(next: PageSchedules): void {
  if (next.runs === schedules.runs && next.nextAt === schedules.nextAt) return;
  schedules = next;
  for (const listener of [...listeners]) listener();
}

export const noPageSchedules = (): void => setPageSchedules(NONE);

export function subscribePageSchedules(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
