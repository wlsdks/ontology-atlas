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
