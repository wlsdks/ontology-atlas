import { useContext, useMemo, useSyncExternalStore } from 'react';
import { LocalVaultStateContext } from './local-vault-context';

export interface GrantedVaultFiles {
  root: FileSystemDirectoryHandle;
  fileHandles: ReadonlyMap<string, FileSystemFileHandle>;
}

const FIELDS = ['status', 'isReloadingSameVault', 'manifest', 'handle', 'fileHandles'] as const;
const NO_STORE = () => () => {};
const NO_VAULT = () => null;

/**
 * `null` while no folder is loaded, or while another folder is loading: the handle map then still
 * belongs to the previous folder. While the picker is open (`opening`) the loaded folder and its map
 * are unchanged, so they stay granted. Reads the context itself, so a surface outside the provider gets null.
 */
export function useGrantedVaultFiles(): GrantedVaultFiles | null {
  const store = useContext(LocalVaultStateContext);
  const read = useMemo(() => (store ? store.reader(FIELDS) : NO_VAULT), [store]);
  const vault = useSyncExternalStore(store?.subscribe ?? NO_STORE, read, read);
  const granted =
    vault !== null &&
    (vault.status === 'loaded' || vault.isReloadingSameVault || (vault.status === 'opening' && vault.manifest !== null));
  const root = granted ? vault.handle : null;
  const fileHandles = vault?.fileHandles;
  return useMemo(() => (root && fileHandles ? { root, fileHandles } : null), [root, fileHandles]);
}
