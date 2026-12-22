import { afterRest, type CancelDelay } from '@/shared/lib/scheduling/delays';

/** The field shows one session's lights once the pointer has rested on it this long. */
export const POINT_REST_MS = 150;

export interface FieldPointed {
  /** The session under the pointer or the keyboard's focus. */
  session: string | null;
  /** The file pressed in the field or in the opened row, marked in both until its session closes. */
  marked: { session: string; path: string } | null;
  /** The listed file that holds focus. */
  focused: string | null;
}

/**
 * What the person points at in the list and in the field, told from one to the other outside React's
 * tree, so a pointer crossing the list renders none of its rows.
 */
export interface FieldPointing {
  subscribe: (listener: () => void) => () => void;
  read: () => FieldPointed;
  /** After a rest, so crossing the rows changes nothing. */
  pointAt: (session: string | null) => void;
  mark: (marked: FieldPointed['marked']) => void;
  focus: (path: string | null) => void;
}

export function createFieldPointing(): FieldPointing {
  let pointed: FieldPointed = { session: null, marked: null, focused: null };
  let resting: CancelDelay | undefined;
  const listeners = new Set<() => void>();
  const tell = (next: Partial<FieldPointed>) => {
    pointed = { ...pointed, ...next };
    listeners.forEach(listener => listener());
  };
  return {
    subscribe: listener => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) resting?.();
      };
    },
    read: () => pointed,
    pointAt: session => {
      resting?.();
      if (session !== pointed.session) resting = afterRest(() => tell({ session }), POINT_REST_MS);
    },
    mark: marked => tell({ marked }),
    focus: focused => tell({ focused }),
  };
}
