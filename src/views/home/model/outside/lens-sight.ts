export interface LensSight {
  /** The line a row of the list points at, for the map to light. */
  pointedInList: string | null;
  /** The line the pointer is on in the map, for the list to light. */
  pointedOnMap: string | null;
  /** The concept whose disc stands for each end, as the map told it last. */
  stands: ReadonlyMap<string, string>;
}

export interface LensSightStore {
  get: () => LensSight;
  subscribe: (tell: () => void) => () => void;
  set: (next: Partial<LensSight>) => void;
  clear: () => void;
}

const NOTHING: LensSight = { pointedInList: null, pointedOnMap: null, stands: new Map() };

/** What moves with the pointer and the zoom, kept beside React so that only the map or the list draws it and never the page around them. */
export function createLensSight(): LensSightStore {
  let sight = NOTHING;
  const listeners = new Set<() => void>();
  const become = (next: LensSight) => {
    sight = next;
    listeners.forEach((tell) => tell());
  };
  return {
    get: () => sight,
    subscribe: (tell) => {
      listeners.add(tell);
      return () => listeners.delete(tell);
    },
    set: (next) => {
      if ((Object.keys(next) as (keyof LensSight)[]).some((key) => next[key] !== sight[key])) become({ ...sight, ...next });
    },
    clear: () => {
      if (sight !== NOTHING) become(NOTHING);
    },
  };
}
