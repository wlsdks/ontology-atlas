import { useSyncExternalStore } from 'react';

/** What a person picked of an agent; what is not named stays as that agent's conversation has it. */
export interface PickedOfAgent {
  /** `null`: the one the person's own settings name. */
  model?: string | null;
  /** A conversation of before. */
  talk?: string;
}

/**
 * What a person picked of another agent than the one they talk with, by folder and agent: the pick of one
 * waits on while they go back to the first. The conversation of that agent takes it once it is on the screen
 * or sends the words left in it, whether it begins, goes on or waited out of sight.
 */
const picked = new Map<string, PickedOfAgent>();
const listeners = new Set<() => void>();

const keyOf = (folder: string, runtimeId: string) => JSON.stringify([folder, runtimeId]);

export const pickAhead = (folder: string, runtimeId: string, of: PickedOfAgent): void => {
  picked.set(keyOf(folder, runtimeId), of);
  listeners.forEach((listener) => listener());
};

const waitsFor = (folder: string | null, runtimeId: string): PickedOfAgent | null =>
  folder === null ? null : picked.get(keyOf(folder, runtimeId)) ?? null;

/** The conversation a start of this agent begins with, before any draw. */
export const talkPickedAhead = (folder: string, runtimeId: string): string | undefined => waitsFor(folder, runtimeId)?.talk;

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** What waits for this conversation; `null` for nothing. `take` leaves nothing for its next one. */
export function usePickedAhead(folder: string | null, runtimeId: string): { of: PickedOfAgent | null; take: () => void } {
  const of = useSyncExternalStore(subscribe, () => waitsFor(folder, runtimeId), () => null);
  const take = () => {
    if (folder !== null && picked.delete(keyOf(folder, runtimeId))) listeners.forEach((listener) => listener());
  };
  return { of, take };
}
