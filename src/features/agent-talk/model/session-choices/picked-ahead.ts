import { useSyncExternalStore } from 'react';

/** What a person picked of an agent; what is not named stays as that agent's conversation has it. */
export interface PickedOfAgent {
  /** `null`: the one the person's own settings name. */
  model?: string | null;
  /** A conversation of before. */
  talk?: string;
}

/**
 * What a person picked of another agent than the one they talk with. The conversation of that agent takes it
 * once it is on the screen, whether it begins, goes on or waited out of sight.
 */
let picked: { folder: string; runtimeId: string; of: PickedOfAgent } | null = null;
const listeners = new Set<() => void>();

function put(next: typeof picked): void {
  picked = next;
  listeners.forEach((listener) => listener());
}

export const pickAhead = (folder: string, runtimeId: string, of: PickedOfAgent): void => put({ folder, runtimeId, of });

const waitsFor = (folder: string | null, runtimeId: string): PickedOfAgent | null =>
  picked !== null && picked.folder === folder && picked.runtimeId === runtimeId ? picked.of : null;

/** The conversation a start of this agent begins with, before any draw. */
export const talkPickedAhead = (folder: string, runtimeId: string): string | undefined => waitsFor(folder, runtimeId)?.talk;

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** What waits for this conversation; `null` for nothing. `take` leaves nothing for another. */
export function usePickedAhead(folder: string | null, runtimeId: string): { of: PickedOfAgent | null; take: () => void } {
  const of = useSyncExternalStore(subscribe, () => waitsFor(folder, runtimeId), () => null);
  return { of, take: () => put(null) };
}
