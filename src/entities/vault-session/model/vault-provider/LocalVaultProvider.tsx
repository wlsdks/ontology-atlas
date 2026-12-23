import { useLayoutEffect, useState, type ReactNode } from "react";
import { useTranslations } from "use-intl";
import { useLatestRef } from "@/shared/lib/use-latest-ref";
import { useLocalVaultInternal } from "../local-vault/use-local-vault";
import { VaultDiffToaster } from "./VaultDiffToaster";
import { TauriVaultHistoryBridge } from "./TauriVaultHistoryBridge";
import { TauriVaultWatchBridge } from "./TauriVaultWatchBridge";
import { TauriVaultIndexBridge } from "./TauriVaultIndexBridge";
import {
  LocalVaultActionsContext,
  LocalVaultStateContext,
  type LocalVaultActions,
  type LocalVaultState,
} from "./local-vault-context";
import { createLocalVaultStore } from "./local-vault-store";

export { useLocalVault, useLocalVaultActions, useLocalVaultState } from "./local-vault-context";

type LocalVaultValue = ReturnType<typeof useLocalVaultInternal>;

function stateOf(value: LocalVaultValue): LocalVaultState {
  return Object.fromEntries(Object.entries(value).filter(([, field]) => typeof field !== "function")) as LocalVaultState;
}

/** One object whose methods call the latest render's actions, so a consumer never sees an action change. */
function useStableActions(value: LocalVaultValue): LocalVaultActions {
  const latest = useLatestRef(value);
  const [actions] = useState(() => {
    const names = Object.keys(value).filter((name) => typeof value[name as keyof LocalVaultValue] === "function");
    return Object.fromEntries(
      names.map((name) => [name, (...args: unknown[]) => (latest.current[name as keyof LocalVaultActions] as (...called: unknown[]) => unknown)(...args)]),
    ) as LocalVaultActions;
  });
  return actions;
}

/**
 * The one vault of the app. Its state lives in a store read through `useLocalVaultState`, so each
 * consumer renders again only for the fields it names; its actions sit in a context that never changes.
 */
export function LocalVaultProvider({ children }: { children: ReactNode }) {
  const t = useTranslations('featuresMisc.localVaultPicker');
  const value = useLocalVaultInternal({ pickerTitle: t('pickerTitle') });
  const state = stateOf(value);
  const [store] = useState(() => createLocalVaultStore(state));
  const actions = useStableActions(value);
  useLayoutEffect(() => store.publish(state));
  return (
    <LocalVaultActionsContext.Provider value={actions}>
      <LocalVaultStateContext.Provider value={store}>
        <VaultDiffToaster />
        <TauriVaultWatchBridge />
        <TauriVaultHistoryBridge />
        <TauriVaultIndexBridge />
        {children}
      </LocalVaultStateContext.Provider>
    </LocalVaultActionsContext.Provider>
  );
}
