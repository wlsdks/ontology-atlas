import { createMirrorMemory, mirrorOf, type FolderMirror } from '@/entities/vault-session/model/held-folder/folder-mirror';
import { FolderStream } from '@/entities/vault-session/model/held-folder/folder-stream';
import type { HeldLists } from '@/entities/vault-session/model/held-folder/held-lists';
import type { FolderMessage, OpenVaultIdentity } from '@/shared/lib/open-vault/open-vault-protocol';

import { changeOpenFolder, startOpenFolder } from '../../scripts/design/look/open-folder-program.mjs';

/** A file of a folder a test opens: its text, or its bytes, and its time in whole milliseconds. */
export type HeldFile = string | { content: string | Uint8Array; mtimeMs?: number };

const FIRST_MTIME_MS = 1_750_000_000_000;

function sentFiles(files: Readonly<Record<string, HeldFile | null>>) {
  return Object.entries(files).map(([relativePath, file], at) => {
    if (file === null) return { relativePath, mtimeMs: 0, content: null };
    const { content, mtimeMs } = typeof file === 'string' ? { content: file, mtimeMs: undefined } : file;
    return { relativePath, mtimeMs: mtimeMs ?? FIRST_MTIME_MS + at * 1000, content };
  });
}

/** One folder held by the app's own Rust code (`site-data serve`), and the mirror screens read of it. */
export interface FolderThroughRust {
  mirror: FolderMirror;
  identity: OpenVaultIdentity;
  /** The number `site-data serve` holds the newest revision's names under, which its searches ask by. */
  names: number | null;
  /** Hands Rust a batch of saved files (`null` for a deleted one) and resolves with the next mirror. */
  save(files: Readonly<Record<string, HeldFile | null>>): Promise<FolderMirror>;
}

/**
 * Opens `files` as the app opens a folder and makes the mirror the session would hold, with the
 * same stream and mirror code, so a test reads what a screen reads.
 */
export async function heldFolderThroughRust(
  files: Readonly<Record<string, HeldFile>>,
  rootName = 'vault',
  ask?: (question: Record<string, unknown>) => Promise<unknown>,
): Promise<FolderThroughRust> {
  const memory = createMirrorMemory();
  let latest: { lists: HeldLists; identity: OpenVaultIdentity } | null = null;
  const stream = new FolderStream(
    {
      progress: () => undefined,
      arriving: () => undefined,
      settled: (lists, identity) => {
        latest = { lists, identity };
      },
      failed: (error) => {
        throw new Error(`the folder failed: ${error}`);
      },
    },
    () => {
      throw new Error('the page missed a message of the folder');
    },
  );
  let names: number | null = null;
  const told = (answered: { ok: { openId: number; messages: unknown[]; snapshot?: number } } | { error: string }) => {
    if ('error' in answered) throw new Error(answered.error);
    for (const message of answered.ok.messages) stream.take(message as FolderMessage);
    names = answered.ok.snapshot ?? names;
    return answered.ok.openId;
  };
  const openId = told(await startOpenFolder(sentFiles(files), ask as never));
  const settled = () => {
    if (!latest) throw new Error('Rust sent no whole folder');
    return mirrorOf(latest.lists, rootName, memory);
  };
  const folder: FolderThroughRust = {
    mirror: settled(),
    identity: latest!.identity,
    names,
    async save(saved) {
      told(await changeOpenFolder(openId, sentFiles(saved), ask as never));
      folder.mirror = settled();
      folder.identity = latest!.identity;
      folder.names = names;
      return folder.mirror;
    },
  };
  return folder;
}
