import { createFile, openToChange, writeAppRecord, type FileToChange } from './checked-save';
import { isNotFoundError } from './not-found';
import { openVaultSidecar } from './vault-sidecar';

/** One file of `.ontology-atlas/`, replaced whole by every write; `read` is `null` while it does not exist. */
export interface SidecarFile {
  read(): Promise<string | null>;
  write(text: string): Promise<void>;
}

async function readForChange(vault: FileSystemDirectoryHandle, name: string): Promise<FileToChange | null> {
  try {
    return await openToChange(await openVaultSidecar(vault, { create: false }), name);
  } catch (error) {
    if (isNotFoundError(error)) return null;
    throw error;
  }
}

/** A record of the app's own last result: the copy of the app that finishes later replaces the other's. */
export function openAppRecordFile(vault: FileSystemDirectoryHandle, name: string): SidecarFile {
  return {
    read: async () => (await readForChange(vault, name))?.text ?? null,
    write: async (text) => writeAppRecord(await openVaultSidecar(vault, { create: true }), name, text),
  };
}

/**
 * A file others change too: another copy of the app, an agent, a person's editor. `write` replaces
 * exactly the text `read` answered, or makes the file that was not there, so it throws
 * `ChangedOnDiskError` when another writer came in between.
 */
export function openSharedSidecarFile(vault: FileSystemDirectoryHandle, name: string): SidecarFile {
  let opened: FileToChange | null = null;
  return {
    read: async () => {
      opened = null;
      const file = await readForChange(vault, name);
      opened = file?.text === null ? null : file;
      return file?.text ?? null;
    },
    write: async (text) => {
      const directory = await openVaultSidecar(vault, { create: true });
      const base = opened;
      opened = null;
      await (base ? base.write(text) : createFile(directory, name, text));
    },
  };
}
