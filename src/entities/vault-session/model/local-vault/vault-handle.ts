import { verifyHandlePermission, type LocalFsHandleRecord } from '@/entities/local-fs-handle';
import { readPickedFolder } from '@/shared/lib/open-vault/tauri-open-vault-tree-facts';
import { tauriVaultPathExists } from '@/shared/lib/vault-folder/native-vault/tauri-vault-files';
import { createTauriVaultHandle } from '@/shared/lib/vault-folder/native-vault/tauri-vault-handle';
import { refusedByNewerGrants } from '@/shared/lib/vault-folder/newer-grants';
import { folderNameOnDisk, getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { noteCodeFolder, noteOpenedProject, projectAroundMap } from '@/shared/lib/vault-folder/project-vault-dir';

/**
 * Does the stored absolute path still resolve to a directory? `missing` means the folder moved or
 * was deleted; a record without a path has nothing to check and resolves.
 */
type VaultRecordResolution = 'ok' | 'missing' | 'grant-needed' | 'newer-grants';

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
    if (refusedByNewerGrants(error)) return 'newer-grants';
    const text = error instanceof Error ? error.message : String(error);
    return text.includes('not-granted') ? 'grant-needed' : 'missing';
  }
}

interface ResolvedVaultHandle {
  /**
   * The folder to open. A map carries its project's name: its own folder is called `atlas` or
   * `ontology` in every project, so two projects could not be told apart.
   */
  handle: FileSystemDirectoryHandle;
  /** The picked folder, when the map inside it opens instead: the screen says so. */
  redirectedFrom: string | null;
  /** Set instead of opening: the picked folder is code with no map, so its map goes in `atlas/`. */
  codeProjectRoot: string | null;
}

const lastSegment = (path: string) => path.split(/[\\/]+/).filter(Boolean).at(-1);

/** The name a folder is kept under: the opened folder's, unless its record holds one that is not a folder's own. */
export function savedNameOf({ handle, redirectedFrom }: ResolvedVaultHandle, name: string): string {
  return redirectedFrom !== null || name === folderNameOnDisk(handle) ? handle.name : name;
}

/**
 * Opens the map a picked project holds, by what Rust read in it (`picked_folder.rs`).
 * `asksForMap`: a door that was to make a map in the folder always asks; opened for its code, the folder asks only
 * where a map stands under another name, which may be a sample.
 * `followHeldMap`: a door that writes something else than a map (a wiki, an organization) writes in the folder picked.
 */
export async function resolveVaultHandle(
  handle: FileSystemDirectoryHandle,
  { asksForMap = 'never', followHeldMap = true }: { asksForMap?: 'never' | 'whereOneStands' | 'always'; followHeldMap?: boolean } = {},
): Promise<ResolvedVaultHandle> {
  const asPicked: ResolvedVaultHandle = { handle, redirectedFrom: null, codeProjectRoot: null };
  const pickedPath = getTauriVaultRootPath(handle);
  if (!pickedPath) return asPicked;
  // eslint-disable-next-line no-restricted-syntax -- a folder that cannot be read opens as picked, which reports its own access problem
  const folder = await readPickedFolder(pickedPath).catch(() => null);
  if (!folder) {
    noteOpenedProject(pickedPath, null);
    return asPicked;
  }
  if (folder.map && followHeldMap) {
    const root = pickedPath.replace(/[/\\]+$/, '');
    const separator = root.includes('\\') && !root.includes('/') ? '\\' : '/';
    const mapPath = [root, ...folder.map.split('/')].join(separator);
    noteOpenedProject(mapPath, folder.projectRoot);
    return { ...asPicked, handle: createTauriVaultHandle(mapPath, lastSegment(root)), redirectedFrom: pickedPath };
  }
  // The answer is about the map that opens; a map left unopened inside says nothing of this folder.
  noteOpenedProject(pickedPath, folder.map ? null : folder.projectRoot);
  if (folder.isCode) {
    const isAsked = asksForMap === 'always' || (asksForMap === 'whereOneStands' && folder.mapElsewhere !== null);
    if (isAsked && folder.map === null) return { ...asPicked, codeProjectRoot: pickedPath };
    noteCodeFolder(pickedPath, folder.map !== null ? 'made' : folder.atlasTaken && folder.mapElsewhere === null ? 'inside' : 'beside');
    return asPicked;
  }
  const project = folder.map === '' ? projectAroundMap(pickedPath) : null;
  return project ? { ...asPicked, handle: createTauriVaultHandle(pickedPath, lastSegment(project)) } : asPicked;
}

export function verifyRead(
  handle: FileSystemDirectoryHandle,
  ask = false,
): Promise<'granted' | 'prompt' | 'denied'> {
  return verifyHandlePermission(handle, 'read', { ask });
}
