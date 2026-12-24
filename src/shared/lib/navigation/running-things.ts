import { withTimeout } from '../scheduling/with-timeout';

/** What runs inside Atlas and ends with it: open terminals, and chats whose agent is at work. */
export interface RunningThings {
  readonly terminals: number;
  readonly chats: number;
}

const NOTHING: RunningThings = { terminals: 0, chats: 0 };
let running = NOTHING;
const listeners = new Set<() => void>();
const readers = new Set<() => Promise<void>>();
/** Shorter than Rust waits for the question to show (`src-tauri/src/app_shell/quit.rs`), so a slow answer costs only the newest count. */
const READ_LIMIT_MS = 1000;

export function holdRunning(kind: keyof RunningThings, count: number): void {
  if (running[kind] === count) return;
  running = { ...running, [kind]: count };
  for (const listener of [...listeners]) listener();
}

export const runningThings = (): RunningThings => running;
export const nothingRunning = (): RunningThings => NOTHING;
export const runsSomething = (): boolean => running.terminals + running.chats > 0;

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
