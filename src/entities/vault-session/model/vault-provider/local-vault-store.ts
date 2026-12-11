import type { LocalVaultState } from "./local-vault-context";

export interface LocalVaultStore {
  read: () => LocalVaultState;
  /** Replaces the state when any field differs; an equal state keeps the old one and wakes no one. */
  publish: (next: LocalVaultState) => void;
  subscribe: (listener: () => void) => () => void;
  /**
   * A reader of the named fields: it answers the same object for as long as none of them changes.
   * Each reader keeps its own last answer, so once the screen holding it is gone nothing keeps what it
   * last saw; a memo in the store would hold a closed folder's manifest for good.
   */
  reader: <Key extends keyof LocalVaultState>(keys: readonly Key[]) => () => Pick<LocalVaultState, Key>;
}

function sameFields<Shape extends object>(left: Shape, right: Shape, keys: readonly (keyof Shape)[]): boolean {
  return keys.every((key) => Object.is(left[key], right[key]));
}

export function createLocalVaultStore(initial: LocalVaultState): LocalVaultStore {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    read: () => state,
    publish: (next) => {
      if (sameFields(state, next, Object.keys(next) as (keyof LocalVaultState)[])) return;
      state = next;
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    reader: <Key extends keyof LocalVaultState>(keys: readonly Key[]) => {
      let last: { from: LocalVaultState; fields: Pick<LocalVaultState, Key> } | null = null;
      return () => {
        if (last && (last.from === state || sameFields(last.from, state, keys))) {
          last.from = state;
          return last.fields;
        }
        last = { from: state, fields: Object.fromEntries(keys.map((key) => [key, state[key]])) as Pick<LocalVaultState, Key> };
        return last.fields;
      };
    },
  };
}
