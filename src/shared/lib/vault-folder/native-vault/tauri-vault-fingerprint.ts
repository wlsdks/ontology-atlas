import { getTauriInvoke } from './tauri-vault-runtime';

/** Native so a 20 MB scan never crosses IPC to produce 64 characters; the web uses `crypto.subtle`. */
export async function nativeVaultFileHashes(
  rootPath: string,
  relativePaths: readonly string[],
): Promise<Map<string, string> | null> {
  const results = await nativeVaultFileHashResults(rootPath, relativePaths);
  if (!results) return null;
  const out = new Map<string, string>();
  for (const [path, sha256] of results) if (sha256) out.set(path, sha256);
  return out;
}

/** The most files one call hashes: the app reads every byte of each before it answers. */
export const VAULT_HASHES_PER_CALL = 256;

/** Every asked path with its sha256, or `null` for a file the app could not open. A longer list goes in several calls, one after another. */
export async function nativeVaultFileHashResults(
  rootPath: string,
  relativePaths: readonly string[],
): Promise<Map<string, string | null> | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  const hashes = new Map<string, string | null>();
  for (let start = 0; start < relativePaths.length; start += VAULT_HASHES_PER_CALL) {
    const rows = await invoke<Array<{ relativePath: string; sha256: string | null }>>(
      'hash_vault_files',
      { rootPath, relativePaths: relativePaths.slice(start, start + VAULT_HASHES_PER_CALL) },
    );
    for (const row of rows) hashes.set(row.relativePath, row.sha256 || null);
  }
  return hashes;
}
