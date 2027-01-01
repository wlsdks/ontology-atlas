import type { ComesOut, LastRun } from '@/shared/contract/closed-window';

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
  /** They want a notice as a task started in Atlas ends its work, at once or after that long. */
  readonly tellsOfTaskEnds: boolean;
  /** Each notice comes with the system's sound. */
  readonly noticesSound: boolean;
  /** The Mac does not sleep by itself while an agent works. */
  readonly keepsAwake: boolean;
  /** For what Moru comes out on the screen of a Mac. */
  readonly comesOut: ComesOut;
  /** The language the window shows, which the menu bar speaks too, also at the next start before a page is there. */
  readonly language: string | null;
  /** The schedule that ran last in this page, where its end has something to say. */
  readonly lastRun: LastRun | null;
}

export const STAYS_IN: ComesOut = { forWaits: false, forFailures: false, afterWorkMinutes: null, forNews: false, forShows: false };

const NOTHING: ForClosedWindow = { schedules: null, isInstalling: false, isHeld: false, installedUpdate: null, tellsOfWaits: false, tellsOfWorkOverMinutes: null, tellsOfTaskEnds: false, noticesSound: false, keepsAwake: false, comesOut: STAYS_IN, language: null, lastRun: null };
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
