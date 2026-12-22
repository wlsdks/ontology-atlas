import { verifyHandlePermission, type LocalFsHandleRecord } from '@/entities/local-fs-handle';
import { readPickedFolder } from '@/shared/lib/open-vault/tauri-open-vault-tree-facts';
import { tauriVaultPathExists } from '@/shared/lib/vault-folder/native-vault/tauri-vault-files';
import { createTauriVaultHandle } from '@/shared/lib/vault-folder/native-vault/tauri-vault-handle';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { noteCodeFolder, projectAroundMap } from '@/shared/lib/vault-folder/project-vault-dir';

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
  /** The picked folder, when the map inside it opens instead: the screen says so. */
  redirectedFrom: string | null;
  /** The project the opened map stands in; null when the folder is no project's map. */
  projectRoot: string | null;
  /** Set instead of opening: the picked folder is code with no map, so its map goes in `atlas/`. */
  codeProjectRoot: string | null;
}

/**
 * The name a folder is kept under. A map takes its project's name: its own folder is called `atlas`
 * or `ontology` in every project, so two projects could not be told apart.
 */
export function savedNameOf({ handle, redirectedFrom, projectRoot }: ResolvedVaultHandle, name: string): string {
  if (redirectedFrom === null && name !== handle.name) return name;
  return projectRoot?.split(/[\\/]+/).filter(Boolean).at(-1) ?? name;
}

/**
 * Opens the map a picked project holds, by what Rust read in it (`picked_folder.rs`).
 * `detectCodeProject`: only the folder picker asks, since a recent or restored folder was already chosen as a map.
 */
export async function resolveVaultHandle(
  handle: FileSystemDirectoryHandle,
  { detectCodeProject = false }: { detectCodeProject?: boolean } = {},
): Promise<ResolvedVaultHandle> {
  const asPicked: ResolvedVaultHandle = { handle, redirectedFrom: null, projectRoot: null, codeProjectRoot: null };
  const pickedPath = getTauriVaultRootPath(handle);
  if (!pickedPath) return asPicked;
  // eslint-disable-next-line no-restricted-syntax -- a folder that cannot be read opens as picked, which reports its own access problem
  const folder = await readPickedFolder(pickedPath).catch(() => null);
  if (!folder) return asPicked;
  if (folder.map) {
    const root = pickedPath.replace(/[/\\]+$/, '');
    const separator = root.includes('\\') && !root.includes('/') ? '\\' : '/';
    const mapPath = [root, ...folder.map.split('/')].join(separator);
    return { ...asPicked, handle: createTauriVaultHandle(mapPath), redirectedFrom: pickedPath, projectRoot: root };
  }
  if (folder.isCode) {
    if (detectCodeProject && folder.map === null) return { ...asPicked, codeProjectRoot: pickedPath };
    noteCodeFolder(pickedPath);
    return asPicked;
  }
  return folder.map === '' ? { ...asPicked, projectRoot: projectAroundMap(pickedPath) } : asPicked;
}

export function verifyRead(
  handle: FileSystemDirectoryHandle,
  ask = false,
): Promise<'granted' | 'prompt' | 'denied'> {
  return verifyHandlePermission(handle, 'read', { ask });
}
