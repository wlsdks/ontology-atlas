import type { ConnectorsChangeAsked, ConnectorsFile } from '@/shared/contract/vault';

import { VAULT_SIDECAR_DIR } from '../vault-sidecar';
import { changedOnDiskErrorOf } from './changed-on-disk';
import { getTauriInvoke, getTauriVaultRootPath } from './tauri-vault-runtime';

export const CONNECTORS_RELATIVE_PATH = `${VAULT_SIDECAR_DIR}/connectors.json`;

/**
 * One change of the open folder's `connectors.json`, made in Rust on the version the page saw
 * (`src-tauri/crates/granted-vault/src/connectors_change.rs`), and the file as it is after. Throws
 * `ChangedOnDiskError` when another writer came first.
 */
export async function changeTauriConnectors(
  handle: FileSystemDirectoryHandle,
  asked: ConnectorsChangeAsked,
): Promise<ConnectorsFile> {
  const invoke = getTauriInvoke();
  const vaultPath = getTauriVaultRootPath(handle);
  if (!invoke || !vaultPath) throw new Error('no-runtime: a server is saved only in the installed app');
  try {
    return await invoke<ConnectorsFile>('vault_connectors_change', { vaultPath, asked });
  } catch (error) {
    throw changedOnDiskErrorOf(error, CONNECTORS_RELATIVE_PATH) ?? error;
  }
}
