/**
 * What Rust has to know of this page once its window is closed: the clock of the schedules, an installed
 * update and what an agent is doing live in the page, and Rust gives the page back or makes it anew by
 * them (`src-tauri/src/app_shell/closed_window.rs`).
 */
export interface ForClosedWindow {
  /** What the schedules of the open folder do; `null` until they were read, which is not the same as none. */
  readonly schedules: { readonly isRunning: boolean; readonly nextAt: number | null } | null;
  readonly isInstalling: boolean;
  /** Something of `holdPage` would go with the page. */
  readonly isHeld: boolean;
  /** The version this run of Atlas has installed, and that a restart brings. */
  readonly installedUpdate: string | null;
  /** The person wants a notice of a session that waits. */
  readonly tellsOfWaits: boolean;
  /** They want a notice of a session that ends work this long; `null` for none. */
  readonly tellsOfWorkOverMinutes: number | null;
  readonly comesOut: MoruComesOut;
  /** The schedule that ran last in this page, where its end has something to say. */
  readonly lastRun: LastRun | null;
}

export interface LastRun {
  readonly id: string;
  readonly name: string;
  readonly result: 'failed' | 'toCheck' | 'toRead';
  /** Of what there is to check or to read. */
  readonly count: number;
}

/** For what Moru comes out on the screen of a Mac. */
export interface MoruComesOut {
  readonly forWaits: boolean;
  readonly forFailures: boolean;
  /** For the end of work that took this long; `null` for none. */
  readonly afterWorkMinutes: number | null;
  /** For what is no session: this Mac, a merge, a plan, a schedule, an update. */
  readonly forNews: boolean;
  /** With others, for a show once all work is over. */
  readonly forShows: boolean;
}

export const STAYS_IN: MoruComesOut = { forWaits: false, forFailures: false, afterWorkMinutes: null, forNews: false, forShows: false };

const NOTHING: ForClosedWindow = { schedules: null, isInstalling: false, isHeld: false, installedUpdate: null, tellsOfWaits: false, tellsOfWorkOverMinutes: null, comesOut: STAYS_IN, lastRun: null };
let known = NOTHING;
const listeners = new Set<() => void>();

export const forClosedWindow = (): ForClosedWindow => known;

export function knowForClosedWindow(change: Partial<ForClosedWindow>): void {
  const next = { ...known, ...change };
  if (JSON.stringify(next) === JSON.stringify(known)) return;
  known = next;
  for (const listener of [...listeners]) listener();
}

const holders = new Set<string>();

/**
 * Says whether `holder` has work or a result that only this page holds and that no question before a quit
 * names. The page then outlives its window until the last of them lets go.
 */
export function holdPage(holder: string, holds: boolean): void {
  if (holds) holders.add(holder);
  else holders.delete(holder);
  knowForClosedWindow({ isHeld: holders.size > 0 });
}

export function subscribeForClosedWindow(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
