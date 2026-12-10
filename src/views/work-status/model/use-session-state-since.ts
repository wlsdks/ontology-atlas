import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { rememberSeenStates, withUnwatched, type SeenState, type WatchedState } from '@/shared/lib/work-status/signals/wait-ages';
import type { AgentSessionRow } from '@/shared/lib/work-status/tauri-work-status';
import type { WorkTracks } from '@/shared/lib/work-status/work-tracks';
import { keepSeenStates, keptSeenStates, sessionWatchSnapshot, subscribeSessionWatch } from './session-watch';

const NOTHING_SEEN: ReadonlyMap<number, SeenState> = new Map();
const NOTHING_WATCHED: ReadonlyMap<number, WatchedState> = new Map();

interface Memory {
  generation: number;
  rows: readonly AgentSessionRow[] | null;
  tracks: WorkTracks | null;
  states: ReadonlyMap<number, SeenState>;
}

/**
 * Since when each listed session has said what it says now: a session first seen counts from its
 * start (a wait from the read that first saw it), a change from the read that saw it. What was seen outlives leaving Workshop until the read
 * is switched off; a state that ran through a span the screen did not watch is marked unwatched.
 * Owns no timer. Nothing before the first answer (`readAtMs` 0). An answer that did not name the
 * sessions (`namesSessions` false: timed out, failed, an unknown form) changes no age, so one bad read
 * never restarts a wait.
 */
export function useSessionStateSince(
  rows: readonly AgentSessionRow[],
  readAtMs: number,
  tracks: WorkTracks | null,
  namesSessions: boolean,
): ReadonlyMap<number, WatchedState> {
  const watch = useSyncExternalStore(subscribeSessionWatch, sessionWatchSnapshot, sessionWatchSnapshot);
  const [memory, setMemory] = useState<Memory>(() => ({ generation: watch.generation, rows: null, tracks: null, states: keptSeenStates(watch.generation) }));
  let current = memory.generation === watch.generation ? memory : { generation: watch.generation, rows: null, tracks: null, states: NOTHING_SEEN };
  if (readAtMs > 0 && namesSessions && (rows !== current.rows || tracks !== current.tracks)) {
    const startedAtMs = new Map<number, number>();
    for (const session of tracks?.sessions ?? []) {
      if (session.pid !== null && session.startedAt !== null) startedAtMs.set(session.pid, session.startedAt * 1000);
    }
    current = { ...current, rows, tracks, states: rememberSeenStates(current.states, rows, readAtMs, pid => startedAtMs.get(pid) ?? null) };
  }
  if (current !== memory) setMemory(current);
  useEffect(() => keepSeenStates(memory.generation, memory.states), [memory]);
  const watched = useMemo(() => withUnwatched(current.states, watch.watchedFromMs), [current.states, watch.watchedFromMs]);
  return readAtMs > 0 ? watched : NOTHING_WATCHED;
}
