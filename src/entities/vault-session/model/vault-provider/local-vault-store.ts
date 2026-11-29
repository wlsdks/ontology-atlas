import type { LocalVaultState } from "./local-vault-context";

export interface LocalVaultStore {
  read: () => LocalVaultState;
  /** Replaces the state when any field differs; an equal state keeps the old one and wakes no one. */
  publish: (next: LocalVaultState) => void;
  subscribe: (listener: () => void) => () => void;
  /** The named fields, as the same object for as long as none of them changes. */
  pick: <Key extends keyof LocalVaultState>(keys: readonly Key[]) => Pick<LocalVaultState, Key>;
}

function sameFields<Shape extends object>(left: Shape, right: Shape, keys: readonly (keyof Shape)[]): boolean {
  return keys.every((key) => Object.is(left[key], right[key]));
}

export function createLocalVaultStore(initial: LocalVaultState): LocalVaultStore {
  let state = initial;
  const listeners = new Set<() => void>();
  const picks = new Map<string, { from: LocalVaultState; fields: Partial<LocalVaultState> }>();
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
    pick: (keys) => {
      const signature = keys.join("\u0000");
      const last = picks.get(signature);
      if (last && (last.from === state || sameFields(last.from, state, keys))) {
        last.from = state;
        return last.fields as Pick<LocalVaultState, (typeof keys)[number]>;
      }
      const fields = Object.fromEntries(keys.map((key) => [key, state[key]])) as Pick<LocalVaultState, (typeof keys)[number]>;
      picks.set(signature, { from: state, fields });
      return fields;
    },
  };
}
