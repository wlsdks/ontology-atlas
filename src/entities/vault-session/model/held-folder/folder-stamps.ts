import { nativeVaultFingerprint, type NativeVaultStamp } from '@/shared/lib/vault-folder/native-vault/tauri-vault-fingerprint';
import type { VaultPathChange } from '@/shared/lib/vault-folder/vault-change-batch';

/**
 * One text that changes when any file's path, time, size or identity does, in whatever order the
 * walk listed them: only compared with the last check's, never stored. O(files log files).
 */
export function stampDigest(entries: readonly NativeVaultStamp[]): string {
  return entries
    .map(({ relativePath, lastModified, size, fileId }) => `${relativePath}\u0000${lastModified}\u0000${size}\u0000${fileId ?? ''}`)
    .sort()
    .join('\u0001');
}

/** The open folder's stamps as one text, from one native walk; `null` outside the app. */
export async function folderStampDigest(rootPath: string): Promise<string | null> {
  const native = await nativeVaultFingerprint(rootPath);
  return native ? stampDigest(native.entries) : null;
}

/** The hidden paths a watcher batch names, such as a file under `.ontology-atlas/`. */
export function dotPathsOf(changes: readonly VaultPathChange[]): string[] {
  return changes
    .map((change) => change.path.normalize('NFC'))
    .filter((path) => path.split('/').some((part) => part.startsWith('.')));
}
