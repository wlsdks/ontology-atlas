import { useSyncExternalStore } from 'react';

export type SetupUnderWay = 'installing' | 'signingIn';

/**
 * The installs and browser sign-ins this window started and has not seen end. Kept outside the card,
 * which goes when its dock shuts while the work goes on, so the map can still say what runs.
 */
const running = new Map<string, readonly { what: SetupUnderWay }[]>();
const listeners = new Set<() => void>();

function keep(runtimeId: string, next: readonly { what: SetupUnderWay }[]): void {
  running.set(runtimeId, next);
  for (const listener of [...listeners]) listener();
}

/** Holds `what` as under way until `work` ends, however it ends. */
export async function whileUnderWay<T>(runtimeId: string, what: SetupUnderWay, work: Promise<T>): Promise<T> {
  const mine = { what };
  keep(runtimeId, [...(running.get(runtimeId) ?? []), mine]);
  try {
    return await work;
  } finally {
    keep(runtimeId, (running.get(runtimeId) ?? []).filter((one) => one !== mine));
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** What runs for this agent now, the last one started; null when nothing does. */
export function useSetupUnderWay(runtimeId: string): SetupUnderWay | null {
  return useSyncExternalStore(subscribe, () => running.get(runtimeId)?.at(-1)?.what ?? null);
}
