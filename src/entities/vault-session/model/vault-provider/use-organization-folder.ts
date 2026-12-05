import { useContext, useSyncExternalStore } from 'react';

import { isOrganizationFolder } from '@/shared/lib/vault-folder/vault-shape';

import { LocalVaultStateContext } from './local-vault-context';

const NO_STORE = () => () => {};
const NO_FOLDER = () => false;

/**
 * Whether the open folder is an organization folder, as the rail and the landing decide it
 * (`isOrganizationFolder`). Reads the context itself, so a surface outside the provider gets `false`.
 */
export function useOrganizationFolder(): boolean {
  const store = useContext(LocalVaultStateContext);
  const read = store ? () => isOrganizationFolder(store.read().manifest?.docs ?? []) : NO_FOLDER;
  return useSyncExternalStore(store?.subscribe ?? NO_STORE, read, read);
}
