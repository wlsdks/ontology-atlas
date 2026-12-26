import { useLayoutEffect, useState, useSyncExternalStore } from 'react';

import type { UndoConversationChanges } from '@/shared/lib/agent-undo';

import { requestStartOf, type RequestStart } from './request-files';

interface Seen {
  start: RequestStart | null;
  running: boolean;
  /** The list that saw it begin; none once that has gone. A conversation can be drawn twice, and only one of them runs it. */
  toldBy: object | null;
  /** The list a person closed or opened by hand, and which of the two. */
  chosen: { list: string; open: boolean } | null;
}

/** Kept for the app's life, by folder and conversation: leaving the screen must not move a file to another request. */
const seen = new Map<string, Seen>();
const listeners = new Set<() => void>();
const UNSEEN: Seen = { start: null, running: false, toldBy: null, chosen: null };

function update(key: string, next: Partial<Seen>): void {
  seen.set(key, { ...(seen.get(key) ?? UNSEEN), ...next });
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

const keyOf = (rootPath: string, conversationId: string): string => `${rootPath}\n${conversationId}`;

/** Where the latest request of a conversation began, as its panel saw it; `null` where none did. */
export const useKeptRequestStart = (rootPath: string | null, conversationId: string | null): RequestStart | null =>
  useSyncExternalStore(subscribe, () => (rootPath && conversationId ? seen.get(keyOf(rootPath, conversationId))?.start ?? null : null), () => null);

/**
 * Where the conversation's latest request began in its list of changes, and whether the person
 * opened or closed it. `changes` is the list as it stands.
 */
export function useRequestStart(rootPath: string | null, conversationId: string | null, changes: UndoConversationChanges | null, running: boolean) {
  const key = rootPath && conversationId ? keyOf(rootPath, conversationId) : null;
  const [self] = useState(() => ({}));
  const current = useSyncExternalStore(subscribe, () => (key === null ? UNSEEN : seen.get(key) ?? UNSEEN), () => UNSEEN);
  useLayoutEffect(() => {
    if (key === null || changes === null) return;
    if (running && !current.running) update(key, { running: true, toldBy: self, start: requestStartOf(changes), chosen: null });
    else if (running && current.toldBy === null) update(key, { toldBy: self });
    if (!running && current.running && (current.toldBy === null || current.toldBy === self)) update(key, { running: false, toldBy: null });
  }, [changes, current.running, current.toldBy, key, running, self]);
  useLayoutEffect(() => () => {
    if (key !== null && seen.get(key)?.toldBy === self) update(key, { toldBy: null });
  }, [key, self]);
  return {
    start: current.start,
    chosen: current.chosen,
    choose: (list: string, open: boolean) => {
      if (key !== null) update(key, { chosen: { list, open } });
    },
  };
}
