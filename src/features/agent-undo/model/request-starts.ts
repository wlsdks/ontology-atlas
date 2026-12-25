import { useLayoutEffect, useSyncExternalStore } from 'react';

import type { UndoConversationChanges } from '@/shared/lib/agent-undo';

import { requestStartOf, type RequestStart } from './request-files';

interface Seen {
  start: RequestStart | null;
  running: boolean;
  /** The list a person closed or opened by hand, and which of the two. */
  chosen: { list: string; open: boolean } | null;
}

/** Kept for the app's life, by folder and conversation: leaving the screen must not move a file to another request. */
const seen = new Map<string, Seen>();
const listeners = new Set<() => void>();
const UNSEEN: Seen = { start: null, running: false, chosen: null };

function update(key: string, next: Partial<Seen>): void {
  seen.set(key, { ...(seen.get(key) ?? UNSEEN), ...next });
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/**
 * Where the conversation's latest request began in its list of changes, and whether the person
 * opened or closed it. `changes` is the list as it stands.
 */
export function useRequestStart(key: string | null, changes: UndoConversationChanges | null, running: boolean) {
  const current = useSyncExternalStore(subscribe, () => (key === null ? UNSEEN : seen.get(key) ?? UNSEEN), () => UNSEEN);
  useLayoutEffect(() => {
    if (key === null || changes === null) return;
    if (running && !current.running) update(key, { running: true, start: requestStartOf(changes), chosen: null });
    if (!running && current.running) update(key, { running: false });
  }, [changes, current.running, key, running]);
  return {
    start: current.start,
    chosen: current.chosen,
    choose: (list: string, open: boolean) => {
      if (key !== null) update(key, { chosen: { list, open } });
    },
  };
}
