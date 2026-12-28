import { HeldOpen, type HeldFolderState } from '@/entities/vault-session/model/held-folder/held-open';
import type { FolderMessage, OpenVaultIdentity } from '@/shared/lib/open-vault/open-vault-protocol';

import type { FixedVault } from './fixed-local-vault';
import { createOpenVaultBridge, type CarriedFile } from './open-vault-bridge';

/** A folder the app's own Rust code holds (`site-data serve`), as the mounted vault shows it. */
export interface HeldVaultThroughRust {
  /** The vault at its newest revision, for `FixedLocalVault`. */
  vault(): FixedVault;
  /** Answers a question about the folder held, for the mocked bridge. */
  invoke(command: string, args: unknown): Promise<unknown>;
  /** Saves files (`null` deletes one) and resolves once the page holds the revision they make. */
  save(files: Readonly<Record<string, string | null>>): Promise<void>;
}

/** Opens `files` as the app opens a folder: the session's own open, over the bridge of the tests. */
export async function heldVaultThroughRust(files: Readonly<Record<string, string>>): Promise<HeldVaultThroughRust> {
  const carried = new Map<string, CarriedFile>();
  let mtimeMs = 1_750_000_000_000;
  const write = (path: string, text: string) => carried.set(path, { mtimeMs: (mtimeMs += 1000), bytes: new TextEncoder().encode(text) });
  for (const [path, text] of Object.entries(files)) write(path, text);

  const bridge = createOpenVaultBridge(() => carried);
  let latest: HeldFolderState | null = null;
  const open = new HeldOpen(
    {
      name: 'vault',
      start: (onMessage: (message: FolderMessage) => void) => bridge.invoke('open_vault_start', { messages: { onmessage: onMessage } }) as Promise<OpenVaultIdentity>,
      fileAt: (path) => ({ getFile: async () => new File([carried.get(path)!.bytes as BlobPart], path, { lastModified: carried.get(path)!.mtimeMs }) }) as unknown as FileSystemFileHandle,
    },
    {
      progress: () => undefined,
      arriving: () => undefined,
      settled: (held) => {
        latest = held;
      },
      failed: (error) => {
        throw new Error(`the folder failed: ${error}`);
      },
    },
  );
  await open.start();
  const handle = {} as FileSystemDirectoryHandle;
  return {
    vault: () => ({ status: 'loaded', isReloadingSameVault: false, handle, manifest: latest!.manifest, fileHandles: latest!.fileHandles }),
    invoke: (command, args) => bridge.invoke(command, args),
    async save(saved) {
      for (const [path, text] of Object.entries(saved)) {
        if (text === null) carried.delete(path);
        else write(path, text);
      }
      await bridge.tellChanges();
    },
  };
}
