/**
 * What Rust has to know of this page once its window is closed: the clock of the schedules, an installed
 * update and what an agent is doing live in the page, and Rust gives the page back or makes it anew by
 * them (`src-tauri/src/app_shell/closed_window.rs`).
 */
export interface ForClosedWindow {
  /** What the schedules of the open folder do; `null` until they were read, which is not the same as none. */
  readonly schedules: { readonly isRunning: boolean; readonly nextAt: number | null } | null;
  readonly isInstalling: boolean;
  /** The version this run of Atlas has installed, and that a restart brings. */
  readonly installedUpdate: string | null;
  /** The person wants a notice of a session that waits. */
  readonly tellsOfWaits: boolean;
}

const NOTHING: ForClosedWindow = { schedules: null, isInstalling: false, installedUpdate: null, tellsOfWaits: false };
let known = NOTHING;
const listeners = new Set<() => void>();

export const forClosedWindow = (): ForClosedWindow => known;

export function knowForClosedWindow(change: Partial<ForClosedWindow>): void {
  const next = { ...known, ...change };
  if (JSON.stringify(next) === JSON.stringify(known)) return;
  known = next;
  for (const listener of [...listeners]) listener();
}

export function subscribeForClosedWindow(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
