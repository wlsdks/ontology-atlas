import { useSyncExternalStore } from 'react';

/**
 * A model a person picked for another agent than the one they talk with. The conversation of that agent takes it
 * once it is on the screen, whether it begins, goes on or waited out of sight.
 */
let picked: { folder: string; runtimeId: string; model: string | null } | null = null;
const listeners = new Set<() => void>();

function put(next: typeof picked): void {
  picked = next;
  listeners.forEach((listener) => listener());
}

/** `model` null: the one the person's own settings name. */
export const pickAhead = (folder: string, runtimeId: string, model: string | null): void => put({ folder, runtimeId, model });

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** What waits for this conversation; `undefined` for nothing. `take` leaves nothing for another. */
export function usePickedAhead(folder: string | null, runtimeId: string): { model: string | null | undefined; take: () => void } {
  const waits = useSyncExternalStore(subscribe, () => picked, () => null);
  const isForThis = waits !== null && waits.folder === folder && waits.runtimeId === runtimeId;
  return { model: isForThis ? waits.model : undefined, take: () => put(null) };
}
