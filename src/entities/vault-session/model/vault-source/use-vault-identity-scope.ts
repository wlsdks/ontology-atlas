import { vaultIdentityScope, type VaultIdentityScope } from '@/entities/docs-vault';
import { folderNameOnDisk } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { useDataSourceMode } from './use-data-source-mode';
import { useLocalVaultState } from '../vault-provider/LocalVaultProvider';

const localHandleIdentity = new WeakMap<FileSystemDirectoryHandle, string>();
let nextLocalHandleIdentity = 1;

function localHandleIdentityName(handle: FileSystemDirectoryHandle): string {
  const existing = localHandleIdentity.get(handle);
  if (existing) return existing;
  const created = `${handle.name}#${nextLocalHandleIdentity}`;
  nextLocalHandleIdentity += 1;
  localHandleIdentity.set(handle, created);
  return created;
}

/**
 * Which vault the screen is looking at, as one string; vault-scoped state must reset when it changes.
 * Derived by `vaultIdentityScope`. Differs from `vaultScopeKey` (pins, recents, tabs):
 * see `entities/docs-vault/lib/vault-scope-key.ts`.
 */
export function useVaultIdentityScope(): VaultIdentityScope {
  const mode = useDataSourceMode();
  const localVault = useLocalVaultState('handle', 'partialTotal', 'status');

  return vaultIdentityScope({
    isLocalLoaded: mode === 'local' && localVault.status === 'loaded',
    // It is part of saved keys, which a new shown name must not lose.
    handleName: localVault.handle ? folderNameOnDisk(localVault.handle) : null,
  });
}

/** Session-only identity for transient state (route cleanup, camera, an open editor baseline). A folder name is display text, not identity (two parents can both hold `ontology/`), so each directory handle gets an in-memory token; never a persisted storage key. */
export function useVaultSessionIdentityScope(): VaultIdentityScope {
  const mode = useDataSourceMode();
  const localVault = useLocalVaultState('handle', 'partialTotal', 'status');

  return vaultIdentityScope({
    // A file watcher rescan keeps the open handle. It is not a switch to no folder,
    // and must not erase the transient observations that caused the rescan.
    isLocalLoaded: mode === 'local' && Boolean(localVault.handle)
      && (localVault.status === 'loaded' || localVault.status === 'loading'),
    handleName: localVault.handle ? localHandleIdentityName(localVault.handle) : null,
  });
}

export function useArrivingVaultIdentityScope(): VaultIdentityScope | null {
  const localVault = useLocalVaultState('handle', 'partialTotal', 'status');
  if (!localVault.partialTotal || !localVault.handle) return null;
  return vaultIdentityScope({
    isLocalLoaded: true,
    handleName: localHandleIdentityName(localVault.handle),
  });
}
