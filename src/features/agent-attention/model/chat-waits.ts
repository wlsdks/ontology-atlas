import { useEffect } from 'react';

import type { AppAddress } from '@/shared/lib/navigation/app-address';

/** What an open request would do, in the five kinds a row words it by; `target` is what it names. */
export interface ChatWaitAsk {
  action: 'execute' | 'edit' | 'delete' | 'read' | 'other';
  target: string | null;
}

/**
 * The permission requests a mounted conversation panel holds open. A conversation's session lives
 * inside its screen, so the panel publishes each open request here and the app reads it from one
 * place. The attention watcher reads only what a notification may name, the agent and the folder's
 * name; the rest stays in this window for the app's own list of what waits: the folder, what the
 * request would do, the person's request that started the turn, and the screen that holds the card.
 * A panel that names none of these leaves them out.
 */
export interface ChatWait {
  agent: string | null;
  folderName: string | null;
  since: number;
  folderRoot?: string | null;
  ask?: ChatWaitAsk | null;
  request?: string | null;
  door?: AppAddress | null;
}

const NO_WAITS: ReadonlyMap<string, ChatWait> = new Map();
let waits: ReadonlyMap<string, ChatWait> = NO_WAITS;
const listeners = new Set<() => void>();

function publish(next: ReadonlyMap<string, ChatWait>) {
  waits = next;
  listeners.forEach((listener) => listener());
}

export const chatWaits = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  read: () => waits,
  readServer: () => NO_WAITS,
  /** `key` names one request: its conversation's session and the request's own id. */
  open(key: string, wait: ChatWait) {
    const next = new Map(waits);
    next.set(key, wait);
    publish(next);
  },
  /**
   * Opens a request, or rewrites what it names in place; its age stays from when it first opened,
   * and a wait that names the same things again changes nothing and tells no one.
   */
  hold(key: string, wait: Omit<ChatWait, 'since'>, now = Date.now()) {
    const held = waits.get(key);
    const next: ChatWait = { ...wait, since: held?.since ?? now };
    if (held && JSON.stringify(held) === JSON.stringify(next)) return;
    chatWaits.open(key, next);
  },
  close(key: string) {
    if (!waits.has(key)) return;
    const next = new Map(waits);
    next.delete(key);
    publish(next);
  },
  reset() {
    publish(NO_WAITS);
  },
};

export type PublishedChatWait = Omit<ChatWait, 'since'> & { key: string };

/** Holds the request open while it is given and the panel is mounted. */
export function usePublishChatWait(wait: PublishedChatWait | null): void {
  const key = wait?.key ?? null;
  useEffect(() => {
    if (key === null) return;
    return () => chatWaits.close(key);
  }, [key]);
  // Every render: a door is written afresh each time, and `hold` keeps a wait that did not change.
  useEffect(() => {
    if (wait === null) return;
    const { key: held, ...named } = wait;
    chatWaits.hold(held, named);
  });
}
