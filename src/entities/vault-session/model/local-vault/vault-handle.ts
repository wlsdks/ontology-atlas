import { verifyHandlePermission, type LocalFsHandleRecord } from '@/entities/local-fs-handle';
import {
  listTauriDirectoryNames,
  listTauriEntryNames,
  tauriVaultPathExists,
} from '@/shared/lib/vault-folder/native-vault/tauri-vault-files';
import { createTauriVaultHandle } from '@/shared/lib/vault-folder/native-vault/tauri-vault-handle';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { isCodeProjectWithoutMap, resolvePickedVaultFolder } from './resolve-picked-vault-folder';

/**
 * Does the stored absolute path still resolve to a directory? `missing` means the folder moved or
 * was deleted; a record without a path has nothing to check and resolves.
 */
type VaultRecordResolution = 'ok' | 'missing' | 'grant-needed';

export async function tauriVaultRecordResolves(
  record: LocalFsHandleRecord,
): Promise<VaultRecordResolution> {
  const rootPath = record.desktopRootPath ?? getTauriVaultRootPath(record.handle);
  if (!rootPath) return 'ok';
  try {
    return (await tauriVaultPathExists(rootPath, 'directory')) ? 'ok' : 'missing';
  } catch (error) {
    // A real folder the user has not re-granted since the access-scope update refuses
    // with this code: the folder is present, so it is access to re-confirm, not a loss.
    // Any other failure (a canonicalize error, say) is treated as gone.
    const text = error instanceof Error ? error.message : String(error);
    return text.includes('not-granted') ? 'grant-needed' : 'missing';
  }
}

interface ResolvedVaultHandle {
  handle: FileSystemDirectoryHandle;
  redirectedFrom: string | null;
  /** Set instead of opening: the picked folder is code with no map, so its map goes in `atlas/`. */
  codeProjectRoot: string | null;
}

/**
 * The name a folder is kept under. A map found inside a picked project takes the project's name:
 * its own folder is called `atlas` in every project, so two projects could not be told apart.
 */
export function savedNameOf({ redirectedFrom }: ResolvedVaultHandle, name: string): string {
  return redirectedFrom?.split(/[\\/]+/).filter(Boolean).at(-1) ?? name;
}

/** `detectCodeProject`: only the folder picker asks, since a recent or restored folder was already chosen as a map. */
export async function resolveVaultHandle(
  handle: FileSystemDirectoryHandle,
  { detectCodeProject = false }: { detectCodeProject?: boolean } = {},
): Promise<ResolvedVaultHandle> {
  const pickedPath = getTauriVaultRootPath(handle);
  if (!pickedPath) return { handle, redirectedFrom: null, codeProjectRoot: null };

  const resolved = await resolvePickedVaultFolder(pickedPath, async (candidate) => {
    try {
      return await listTauriDirectoryNames(candidate);
    } catch {
      return null;
    }
  });
  if (resolved.redirected) {
    return { handle: createTauriVaultHandle(resolved.rootPath), redirectedFrom: pickedPath, codeProjectRoot: null };
  }
  if (!detectCodeProject) return { handle, redirectedFrom: null, codeProjectRoot: null };
  let rootNames: readonly string[] = [];
  try {
    rootNames = await listTauriEntryNames(pickedPath);
  } catch {
    // An unreadable listing opens the folder as picked, which reports its own access problem.
  }
  return { handle, redirectedFrom: null, codeProjectRoot: isCodeProjectWithoutMap(rootNames) ? pickedPath : null };
}

export function verifyRead(
  handle: FileSystemDirectoryHandle,
  ask = false,
): Promise<'granted' | 'prompt' | 'denied'> {
  return verifyHandlePermission(handle, 'read', { ask });
}
