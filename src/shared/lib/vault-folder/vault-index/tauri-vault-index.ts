import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';
import { listen } from '@tauri-apps/api/event';
import type { RemovalsTold } from '@/shared/contract/vault';
import { call } from '@/shared/lib/atlas-client/call';
import { definePreference } from '@/shared/lib/preferences/preference-storage/define-preference';

/**
 * The installed app's search index of every Markdown file (`src-tauri/crates/vault-index`). It
 * lives in the OS cache folder, holds only what can be rebuilt from the files, and never leaves
 * the computer. The web has none and every call here answers `null`, so search covers titles.
 */

/** Held in localStorage and sent with every command; off means no index files exist. */
export const vaultIndexPreference = definePreference({
  key: 'ontology-atlas:vault-index:v1',
  values: ['on', 'off'] as const,
  fallback: 'on',
});

/**
 * `partial`: ready over the part of the folder the walk reached before its limit. `unavailable`: the
 * index could not be opened or written. `unreadable`: the folder could not be listed.
 */
export type VaultIndexState =
  | 'off'
  | 'absent'
  | 'building'
  | 'ready'
  | 'partial'
  | 'paused'
  | 'unavailable'
  | 'unreadable';

export interface VaultIndexStatus {
  state: VaultIndexState;
  indexed: number;
  total: number;
  sizeBytes: number;
  allBytes: number;
  vaults: number;
}

export interface VaultIndexHit {
  path: string;
  rank: number;
}

export interface VaultIndexAnswer {
  hits: VaultIndexHit[];
  status: VaultIndexStatus;
}

const enabled = () => vaultIndexPreference.read() === 'on';

export async function vaultIndexStatus(rootPath: string | null): Promise<VaultIndexStatus | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return invoke('vault_index_status', { rootPath, enabled: enabled() });
}

/** A stamp pass in the background; `opened` marks a fresh open of the folder. */
export async function syncVaultIndex(rootPath: string, opened: boolean): Promise<VaultIndexStatus | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return invoke('vault_index_sync', { rootPath, enabled: enabled(), opened });
}

export async function searchVaultIndex(
  rootPath: string,
  query: string,
  limit: number,
): Promise<VaultIndexAnswer | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return invoke('vault_index_search', { rootPath, query, limit, enabled: enabled() });
}

/** Deletes the open folder's index, or every folder's with `null`; it stays deleted until reopened. */
export async function clearVaultIndex(rootPath: string | null): Promise<VaultIndexStatus | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return invoke('vault_index_clear', { rootPath, enabled: enabled() });
}

const forgettingListeners = new Set<(rootPath: string | null) => void>();

/** Called as a folder is taken off the list, or with `null` as every permission is, before anything of it is deleted. */
export function onFolderForgetting(listener: (rootPath: string | null) => void): () => void {
  forgettingListeners.add(listener);
  return () => { forgettingListeners.delete(listener); };
}

/** Deletes what Atlas keeps of a folder taken off the folder list, and its permission but for the folders staying on it; the folder itself is never touched. */
export async function forgetVaultIndex(rootPath: string, stayingRootPaths: readonly string[]): Promise<void> {
  for (const listener of forgettingListeners) listener(rootPath);
  const invoke = nativeInvoke();
  if (!invoke) return;
  await invoke('vault_index_forget', { rootPath, stayingRootPaths });
}

/** Takes back every permission Atlas saved, also one that no folder of the list shows, and deletes every undo history. */
export async function forgetEveryGrant(): Promise<void> {
  for (const listener of forgettingListeners) listener(null);
  await nativeInvoke()?.('vault_index_forget', { rootPath: null, stayingRootPaths: [] });
}

/** What each of `removals` would take off `listed`, the whole list, or `untold` when the app could not tell. */
export async function askRemovals(listed: readonly string[], removals: readonly string[][]): Promise<RemovalsTold | 'untold'> {
  if (!nativeInvoke()) return { removals: removals.map(() => ({ maps: [], codeFolders: [], unchecked: false })), unlisted: 0, undoLeft: false };
  const reply = await call('vault_removals_told', { listed, removals });
  return reply.kind === 'ok' ? reply.value : 'untold';
}

/**
 * What `vault-index-updated` carries. `rootPath` is the folder as this app first named it to the
 * index; `changed` means a pass changed what a search finds, so an open query asks again.
 */
export interface VaultIndexUpdate {
  rootPath: string;
  status: VaultIndexStatus;
  changed: boolean;
}

/**
 * Calls `onUpdate` with each update the app sends for any folder: as a pass starts, while its
 * progress moves, after it changed rows and when it ends. Resolves to the unsubscribe; on the web
 * nothing fires.
 */
export async function onVaultIndexUpdated(onUpdate: (update: VaultIndexUpdate) => void): Promise<() => void> {
  if (!nativeInvoke()) return () => undefined;
  return listen<VaultIndexUpdate>('vault-index-updated', (event) => onUpdate(event.payload));
}
