import { useMemo, useSyncExternalStore } from 'react';

import { samePlace, type LastPlace } from './last-place';

/** What the map showed last (`placeOfSearch` of its address) and the Concepts search. */
const EMPTY_CONTEXT: { place: LastPlace; query: string } = { place: {}, query: '' };

function createReadingContext() {
  let snapshot = EMPTY_CONTEXT;
  const listeners = new Set<() => void>();
  return {
    read: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    leaveAt: (place: LastPlace) => {
      if (samePlace(snapshot.place, place)) return;
      snapshot = { ...snapshot, place };
      listeners.forEach((listener) => listener());
    },
    search: (query: string) => {
      if (snapshot.query === query) return;
      snapshot = { ...snapshot, query };
      listeners.forEach((listener) => listener());
    },
  };
}

const folderContexts = new WeakMap<object, ReturnType<typeof createReadingContext>>();

export function useMapReadingContext(scope: object | null) {
  const store = useMemo(() => {
    if (!scope) return createReadingContext();
    let context = folderContexts.get(scope);
    if (!context) {
      context = createReadingContext();
      folderContexts.set(scope, context);
    }
    return context;
  }, [scope]);
  const snapshot = useSyncExternalStore(store.subscribe, store.read, () => EMPTY_CONTEXT);
  return { ...snapshot, leaveAt: store.leaveAt, search: store.search };
}
