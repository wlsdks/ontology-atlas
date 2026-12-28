import { useEffect, useSyncExternalStore } from 'react';

/** What Work knows and the bar at the foot of the window shows beside this computer, while Work is on the screen. */
export interface WorkInTheBar {
  /** How many worktrees the repository has, and what is left in them. `null`: none is read. */
  trees: { count: number; says: string | null } | null;
  /** The GB left on a disk that runs short; `null` before that. */
  freeGb: number | null;
}

let told: WorkInTheBar | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
function tell(next: WorkInTheBar | null) {
  told = next;
  for (const listener of listeners) listener();
}

export function useTellTheBar(count: number | null, says: string | null, freeGb: number | null): void {
  useEffect(() => tell({ trees: count === null ? null : { count, says }, freeGb }), [count, says, freeGb]);
  useEffect(() => () => tell(null), []);
}

export const useWorkInTheBar = (): WorkInTheBar | null => useSyncExternalStore(subscribe, () => told, () => null);
