import type { toldRecord } from '@/shared/lib/vault-folder/told-record';
import type { ConnectorsMedium } from '@/shared/lib/connectors/connector-store';

import { RECORD_FILES, recordAnswer } from '../../scripts/design/look/source-text-program.mjs';

const CONNECTORS = RECORD_FILES.vault_connectors;

const toldOf = (text: string | null | undefined) => recordAnswer('vault_connectors', text) as ReturnType<ConnectorsMedium['told']>;

/** The connectors file as a text a test holds, `null` for none, told by the app's own Rust code. */
export const connectorsText = (read: () => string | null, write: (text: string) => Promise<void> | void): ConnectorsMedium => ({
  told: () => toldOf(read()),
  file: { read: async () => read(), write: async (text) => write(text) },
});

const heldBy = new WeakMap<object, Map<string, string>>();

/** `told-record` for a folder of `fakeConnectorsVault`, which has no path to ask the app with. */
export const toldFromFakeVault = {
  toldRecord: ((_, handle) => toldOf(heldBy.get(handle)?.get(CONNECTORS))) as typeof toldRecord,
};

/** A folder held in memory with the connectors file in it, for the page's real store. */
export function fakeConnectorsVault(seed?: string, rootPath?: string) {
  const files = new Map<string, string>(seed === undefined ? [] : [[CONNECTORS, seed]]);
  /** Every text the connectors file was given, in order. */
  const writes: string[] = [];
  const directories = new Set<string>(seed === undefined ? [] : ['.ontology-atlas']);
  const missing = () => new DOMException('not found', 'NotFoundError');
  const fileAt = (path: string) => ({
    getFile: async () => new File([files.get(path)!], 'file'),
    createWritable: async () => {
      let text = '';
      return {
        write: async (chunk: string) => { text += chunk; },
        close: async () => {
          files.set(path, text);
          if (path === CONNECTORS) writes.push(text);
        },
      };
    },
  });
  const handle = {
    ...(rootPath ? { rootPath } : {}),
    getDirectoryHandle: async (name: string, options?: { create?: boolean }) => {
      if (!directories.has(name) && !options?.create) throw missing();
      directories.add(name);
      return {
        getFileHandle: async (fileName: string, fileOptions?: { create?: boolean }) => {
          const path = `${name}/${fileName}`;
          if (!files.has(path) && !fileOptions?.create) throw missing();
          return fileAt(path);
        },
      };
    },
  } as unknown as FileSystemDirectoryHandle;
  heldBy.set(handle, files);
  return { handle, files, writes };
}
