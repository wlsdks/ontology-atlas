import { withTimeout } from '../scheduling/with-timeout';

/**
 * What ends with Atlas: open terminals, chats whose agent is at work, and works of which no note could be
 * kept, so the next run does not list them.
 */
export interface RunningThings {
  readonly terminals: number;
  readonly chats: number;
  readonly notKept: number;
  /** Those of the open terminals in which an agent was started and not left; it may be at work or done. */
  readonly agents: number;
}

/** How one that could go on without Atlas stands: its agent waits for the person, works or rests, or a program runs in it. */
export type GoingOnStands = 'waits' | 'works' | 'rests' | 'runs';

export interface GoingOn {
  readonly key: string;
  readonly name: string;
  readonly stands: GoingOnStands;
  /** Since when it waits for the person, where that is known. */
  readonly waitsSinceMs: number | null;
}

const NOTHING: RunningThings = { terminals: 0, chats: 0, notKept: 0, agents: 0 };
let running = NOTHING;
const NONE: readonly GoingOn[] = [];
let goingOn = NONE;
const listeners = new Set<() => void>();
const readers = new Set<() => Promise<void>>();
/** Shorter than Rust waits for the question to show (`src-tauri/src/app_shell/quit.rs`), so a slow answer costs only the newest count. */
const READ_LIMIT_MS = 1000;

export function holdRunning(kind: keyof RunningThings, count: number): void {
  if (running[kind] === count) return;
  running = { ...running, [kind]: count };
  for (const listener of [...listeners]) listener();
}

/** What runs in the terminals, one row for each task or terminal of a project. */
export function holdGoingOn(rows: readonly GoingOn[]): void {
  if (JSON.stringify(rows) === JSON.stringify(goingOn)) return;
  goingOn = rows;
  for (const listener of [...listeners]) listener();
}

export const thingsGoingOn = (): readonly GoingOn[] => goingOn;
export const nothingGoingOn = (): readonly GoingOn[] => NONE;
export const runningThings = (): RunningThings => running;
export const nothingRunning = (): RunningThings => NOTHING;
export const runsSomething = (): boolean => running.terminals + running.chats + running.notKept > 0;

export function subscribeRunning(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** `read` counts again: a terminal can end while no screen looks. */
export function followRunning(read: () => Promise<void>): () => void {
  readers.add(read);
  return () => void readers.delete(read);
}

/** Resolves once everything was counted again, or the wait for it is over. */
export async function countRunningAgain(): Promise<void> {
  // eslint-disable-next-line no-restricted-syntax -- the last count stands, and the question shows it
  await withTimeout(Promise.all([...readers].map((read) => read())), READ_LIMIT_MS).catch(() => undefined);
}
