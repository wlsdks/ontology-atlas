import { useLayoutEffect, useState, type ReactNode } from 'react';

import {
  LocalVaultActionsContext,
  LocalVaultStateContext,
  type LocalVaultActions,
  type LocalVaultState,
} from '@/entities/vault-session/model/vault-provider/local-vault-context';
import { createLocalVaultStore } from '@/entities/vault-session/model/vault-provider/local-vault-store';

/** The fields and actions a test gives the vault; the rest stay absent. */
export type FixedVault = Partial<LocalVaultState & LocalVaultActions>;

/**
 * Provides `vault` as the mounted vault's state and actions. Each render publishes a copy of its fields,
 * so a field a test reassigns before a rerender reaches the consumers like a load would.
 */
export function FixedLocalVault({ vault, children }: { vault: FixedVault; children: ReactNode }) {
  const [store] = useState(() => createLocalVaultStore({ ...vault } as LocalVaultState));
  useLayoutEffect(() => store.publish({ ...vault } as LocalVaultState));
  return (
    <LocalVaultActionsContext.Provider value={vault as LocalVaultActions}>
      <LocalVaultStateContext.Provider value={store}>{children}</LocalVaultStateContext.Provider>
    </LocalVaultActionsContext.Provider>
  );
}
