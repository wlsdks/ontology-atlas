import { createContext, useContext, useMemo, useSyncExternalStore } from "react";
import type { useLocalVaultInternal } from "../local-vault/use-local-vault";
import type { LocalVaultStore } from "./local-vault-store";

type LocalVaultValue = ReturnType<typeof useLocalVaultInternal>;

type ActionName = { [Key in keyof LocalVaultValue]: LocalVaultValue[Key] extends (...args: never[]) => unknown ? Key : never }[keyof LocalVaultValue];

/** What the vault knows; it changes as folders open, load and change on disk. */
export type LocalVaultState = Omit<LocalVaultValue, ActionName>;

/** What can be asked of the vault. Each keeps its identity for as long as the provider is mounted. */
export type LocalVaultActions = Pick<LocalVaultValue, ActionName>;

export const LocalVaultStateContext = createContext<LocalVaultStore | null>(null);
export const LocalVaultActionsContext = createContext<LocalVaultActions | null>(null);

/**
 * A silent fallback would turn the vault's source-of-truth contract into stub data, so a read outside
 * the provider fails.
 */
function outsideProvider(): never {
  throw new Error(
    "The vault was read outside <LocalVaultProvider>. " +
      "Mount the provider in src/app/router/AppLocaleLayout.tsx (already done for " +
      "production paths). Tests rendering components that consume the " +
      "vault must wrap them in <LocalVaultProvider>.",
  );
}

function useLocalVaultStore(): LocalVaultStore {
  return useContext(LocalVaultStateContext) ?? outsideProvider();
}

/**
 * The named fields of the vault's state. The component renders again only when one of them changes,
 * so a screen that reads the folder's handle does not follow every activity-log tick.
 */
export function useLocalVaultState<Key extends keyof LocalVaultState>(...keys: Key[]): Pick<LocalVaultState, Key> {
  const store = useLocalVaultStore();
  const signature = keys.join("\u0000");
  // The reader lives with this screen, so its last answer goes when the screen does.
  const read = useMemo(() => store.reader((signature === "" ? [] : signature.split("\u0000")) as Key[]), [store, signature]);
  return useSyncExternalStore(store.subscribe, read, read);
}

export function useLocalVaultActions(): LocalVaultActions {
  return useContext(LocalVaultActionsContext) ?? outsideProvider();
}

/**
 * The named state fields beside every action, as one object that keeps its identity while those fields
 * hold: for code that hands "the vault" on to helpers that read and write it.
 */
export function useLocalVault<Key extends keyof LocalVaultState>(...keys: Key[]): Pick<LocalVaultState, Key> & LocalVaultActions {
  const state = useLocalVaultState(...keys);
  const actions = useLocalVaultActions();
  return useMemo(() => ({ ...state, ...actions }), [state, actions]);
}
