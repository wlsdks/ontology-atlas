import { ChangedOnDiskError } from '@/shared/lib/vault-folder/native-vault/changed-on-disk';
import { isNotFoundError, openVaultSidecar } from '@/shared/lib/vault-folder/vault-sidecar';

/** One file of `.ontology-atlas/`, replaced whole by every write; `read` is `null` while it does not exist. */
export interface SidecarFile {
  read(): Promise<string | null>;
  write(text: string): Promise<void>;
}

export function openSidecarFile(vault: FileSystemDirectoryHandle, name: string): SidecarFile {
  return {
    read: async () => {
      try {
        const directory = await openVaultSidecar(vault, { create: false });
        const file = await directory.getFileHandle(name);
        return await (await file.getFile()).text();
      } catch (error) {
        if (isNotFoundError(error)) return null;
        throw error;
      }
    },
    write: async (text) => {
      const directory = await openVaultSidecar(vault, { create: true });
      const file = await directory.getFileHandle(name, { create: true });
      const writable = await file.createWritable();
      await writable.write(text);
      await writable.close();
    },
  };
}

/**
 * A file each copy of the app changes by reading it and writing it back. `write` goes through the
 * handle `read` opened, so it throws `ChangedOnDiskError` when another writer came in between.
 */
export function openSharedSidecarFile(vault: FileSystemDirectoryHandle, name: string): SidecarFile {
  let opened: FileSystemFileHandle | null = null;
  return {
    read: async () => {
      opened = null;
      try {
        const directory = await openVaultSidecar(vault, { create: false });
        const file = await directory.getFileHandle(name);
        const text = await (await file.getFile()).text();
        opened = file;
        return text;
      } catch (error) {
        if (isNotFoundError(error)) return null;
        throw error;
      }
    },
    write: async (text) => {
      const directory = await openVaultSidecar(vault, { create: true });
      const file = opened ?? (await createAbsentFile(directory, name));
      const writable = await file.createWritable();
      await writable.write(text);
      await writable.close();
    },
  };
}

/** `create` opens a file that appeared since the read as it is, so its text is looked at before it is written over. */
async function createAbsentFile(directory: FileSystemDirectoryHandle, name: string): Promise<FileSystemFileHandle> {
  const file = await directory.getFileHandle(name, { create: true });
  if ((await (await file.getFile()).text()) === '') return file;
  throw new ChangedOnDiskError(name, Number.NaN, Number.NaN, `${name} was made since it was read (changed on disk)`);
}

/** Runs a read-then-write `change` again, once, when another writer came between its read and its write. */
export async function retryOnceIfChanged<Answer>(change: () => Promise<Answer>): Promise<Answer> {
  try {
    return await change();
  } catch (error) {
    if (!(error instanceof ChangedOnDiskError)) throw error;
    return change();
  }
}
