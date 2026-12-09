import { useEffect } from 'react';

/**
 * The permission requests a mounted conversation panel holds open. A conversation's session lives
 * inside its screen, so the panel publishes each open request here and the attention watcher reads
 * it; only what a notification may name is kept: the agent and the folder's name.
 */
export interface ChatWait {
  agent: string | null;
  folderName: string | null;
  since: number;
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

/** Holds the request open while it is given and the panel is mounted. */
export function usePublishChatWait(wait: { key: string; agent: string | null; folderName: string | null } | null): void {
  const key = wait?.key ?? null;
  const agent = wait?.agent ?? null;
  const folderName = wait?.folderName ?? null;
  useEffect(() => {
    if (key === null) return;
    chatWaits.open(key, { agent, folderName, since: Date.now() });
    return () => chatWaits.close(key);
  }, [agent, folderName, key]);
}
