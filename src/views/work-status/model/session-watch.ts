import type { SeenState } from '@/shared/lib/work-status/signals/wait-ages';

/**
 * Answers come every few seconds while Workshop shows (an ask every 2 s, each within Rust's 5 s
 * cap); a longer silence means the screen was hidden or left.
 */
export const UNWATCHED_AFTER_MS = 15_000;

/** Since when the session list has been watched without a break; `generation` counts switch-offs. */
export interface SessionWatch {
  generation: number;
  /** The first answer after the last unwatched span; `null` before any answer. */
  watchedFromMs: number | null;
}

const NOTHING_SEEN: ReadonlyMap<number, SeenState> = new Map();

let watch: SessionWatch = { generation: 0, watchedFromMs: null };
let lastAnswerMs: number | null = null;
let kept: { generation: number; states: ReadonlyMap<number, SeenState> } | null = null;
const listeners = new Set<() => void>();

function publish(next: SessionWatch) {
  watch = next;
  for (const listener of listeners) listener();
}

export function subscribeSessionWatch(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const sessionWatchSnapshot = (): SessionWatch => watch;

/** An answer of the session list arrived at `atMs`; after a silence, watching starts again from it. */
export function noteSessionAnswer(atMs: number): void {
  const broke = lastAnswerMs === null || atMs - lastAnswerMs > UNWATCHED_AFTER_MS;
  lastAnswerMs = atMs;
  if (broke) publish({ ...watch, watchedFromMs: atMs });
}

/** The read was switched off: what was seen leaves memory, and the next answer starts from nothing. */
export function forgetSessionWatch(): void {
  lastAnswerMs = null;
  kept = null;
  publish({ generation: watch.generation + 1, watchedFromMs: null });
}

/** Keeps what the screen saw past its unmount, so leaving Workshop resets no age. */
export function keepSeenStates(generation: number, states: ReadonlyMap<number, SeenState>): void {
  if (generation === watch.generation) kept = { generation, states };
}

export function keptSeenStates(generation: number): ReadonlyMap<number, SeenState> {
  return kept?.generation === generation ? kept.states : NOTHING_SEEN;
}
