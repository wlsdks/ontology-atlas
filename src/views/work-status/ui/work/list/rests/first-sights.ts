import { withSights, type Sights, type TaskRest } from '../../../../model/work/put-away';

let sights: Sights = new Map();
const listeners = new Set<() => void>();

/** When the list first showed each end. Of the page and not of the list, so leaving Work starts no clock anew. */
export const firstSights = {
  read: () => sights,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  see(rests: ReadonlyMap<string, TaskRest>, nowMs: number) {
    const next = withSights(sights, rests, nowMs);
    if (next === sights) return;
    sights = next;
    listeners.forEach((listener) => listener());
  },
};
