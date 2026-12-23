import { invoke as tauriInvoke, isTauri } from '@tauri-apps/api/core';

export type TauriInvoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

export function getTauriInvoke(): TauriInvoke | null {
  if (typeof window === 'undefined') return null;
  if (!isTauri()) return null;
  return (command, args) => tauriInvoke(command, args);
}

export function isTauriVaultRuntime(): boolean {
  return getTauriInvoke() !== null;
}

/** Where the app's commands find a file: the granted folder and the path below it. */
export interface NativePlace {
  rootPath: string;
  relativePath: string;
  invoke: TauriInvoke;
}

/** What the app's own handles answer, so a save knows them without importing their classes. */
export interface PlacedHandle {
  placeOf(name: string): NativePlace;
}

/** The place of a file handle (`name` empty), or of `name` in a folder's; `null` for a handle that is not the app's. */
export function nativePlaceOf(handle: FileSystemHandle, name = ''): NativePlace | null {
  return 'placeOf' in handle ? (handle as unknown as PlacedHandle).placeOf(name) : null;
}

export function getTauriVaultRootPath(handle: FileSystemDirectoryHandle): string | undefined {
  return (handle as unknown as { rootPath?: string }).rootPath;
}

/** The folder's own name on disk. `handle.name` is what screens call it, which for a map is its project. */
export function folderNameOnDisk(handle: FileSystemDirectoryHandle): string {
  return getTauriVaultRootPath(handle)?.split(/[\\/]+/).filter(Boolean).at(-1) ?? handle.name;
}

/** The one folder a handle opens, by its full path; two folders may share a name. A handle outside the app knows only its name. */
export function folderPathOnDisk(handle: FileSystemDirectoryHandle): string {
  return getTauriVaultRootPath(handle) ?? handle.name;
}
