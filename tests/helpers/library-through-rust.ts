/**
 * A folder's Library as the app makes it: the app's own Rust (`site-data serve`) holds files given
 * as text, and `useLibraryModel` draws its answers. Importing this installs the app's runtime, so
 * import it before a module that asks for one.
 */
import { createHash } from 'node:crypto';

import { act, renderHook } from '@testing-library/react';

import type { VaultManifest } from '@/entities/docs-vault';
import { spliced } from '@/entities/vault-session';
import { HeldOpen, type HeldFolderState } from '@/entities/vault-session/model/held-folder/held-open';
import { useLibraryModel, type LibraryUiModel } from '@/features/library';
import type { LibraryPage, LibraryQuestion, LibrarySource, MeasuredSource } from '@/shared/lib/open-vault/library-protocol';
import type { FolderMessage, OpenVaultIdentity } from '@/shared/lib/open-vault/open-vault-protocol';
import type { LibraryAnswer } from '@/shared/lib/open-vault/tauri-open-vault-library';

import { createOpenVaultBridge, type CarriedFile } from './open-vault-bridge';
import { waitFor } from './wait-for';

export interface RuntimeCall {
  command: string;
  args: Record<string, unknown>;
}

/** One folder Rust holds, with what the page asked of the runtime while it was the newest one. */
export interface LibraryFolder {
  root: string;
  calls: RuntimeCall[];
  held(): HeldFolderState;
  manifest(): VaultManifest;
  /** Asks Rust one question past the page, read now in English and UTC. */
  ask<Question extends LibraryQuestion>(question: Question): Promise<LibraryAnswer<Question['asks']>>;
  /** Saves files (`null` deletes one) and resolves once the page holds the revision they make. */
  save(files: Readonly<Record<string, string | null>>): Promise<void>;
  /** Keeps every later answer to `command` back until the returned function lets the next one through. */
  hold(command: string): () => Promise<void>;
}

const FIRST_MTIME_MS = 1_750_000_000_000;

let current: ((command: string, args: Record<string, unknown>) => Promise<unknown>) | null = null;
const host = globalThis as unknown as { isTauri?: boolean; __TAURI_INTERNALS__?: { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> } };
host.isTauri = true;
host.__TAURI_INTERNALS__ = {
  invoke: (command, args = {}) => (current ? current(command, args) : Promise.reject(new Error(`No folder is open to answer ${command}`))),
};

export const sha256Of = (text: string) => createHash('sha256').update(text).digest('hex');

/** A wiki page that keeps the contract, citing `sources` with the hash of each text it was written from. */
export function wikiPageText({ title, sources = {}, compiledAt = '2025-06-10T00:00:00Z', summary = `About ${title}.`, facts, extra = '' }: {
  title: string;
  sources?: Readonly<Record<string, string>>;
  compiledAt?: string;
  summary?: string;
  /** Lines under `## Facts`; by default one per source. */
  facts?: readonly string[];
  /** More frontmatter lines, each ending in a line break. */
  extra?: string;
}): string {
  const paths = Object.keys(sources);
  return [
    '---', `title: ${title}`, 'created_by: agent:test', `compiled_at: ${compiledAt}`, `sources: [${paths.join(', ')}]`,
    paths.length > 0 ? 'source_hash:' : 'source_hash: {}', ...paths.map((path) => `  ${path}: ${sha256Of(sources[path]!)}`),
    'status: draft', `summary: ${summary}`, `${extra}---`, '',
    '## Summary', '', summary, '', '## Facts', '', ...(facts ?? paths.map((path) => `- A fact. [[src:${path}#l1]]`)), '',
    '## Decisions', '', '## Open questions', '', '## Not in sources', '',
  ].join('\n');
}

/** Opens `files` as the app opens a folder; a path in `unreadable` is listed and cannot be hashed. */
export async function openLibraryFolder(
  files: Readonly<Record<string, string>>,
  { root = '/vault', unreadable = [] }: { root?: string; unreadable?: readonly string[] } = {},
): Promise<LibraryFolder> {
  const carried = new Map<string, CarriedFile>();
  let mtimeMs = FIRST_MTIME_MS;
  const write = (path: string, text: string) => carried.set(path, { mtimeMs: (mtimeMs += 1000), bytes: new TextEncoder().encode(text) });
  for (const [path, text] of Object.entries(files)) write(path, text);

  const bridge = createOpenVaultBridge(() => carried);
  const calls: RuntimeCall[] = [];
  const gates = new Map<string, Array<() => void>>();
  const answer = async (command: string, args: Record<string, unknown>) => {
    if (command !== 'hash_vault_files') return bridge.invoke(command, args);
    return (args.relativePaths as string[]).map((relativePath) => {
      const file = unreadable.includes(relativePath) ? undefined : carried.get(relativePath);
      return { relativePath, sha256: file ? createHash('sha256').update(file.bytes).digest('hex') : null };
    });
  };
  current = async (command, args) => {
    calls.push({ command, args });
    const gate = gates.get(command);
    if (gate) await new Promise<void>((resolve) => gate.push(resolve));
    return answer(command, args);
  };

  let latest: HeldFolderState | null = null;
  const open = new HeldOpen(
    {
      name: 'vault',
      start: (onMessage: (message: FolderMessage) => void) => bridge.invoke('open_vault_start', { messages: { onmessage: onMessage } }) as Promise<OpenVaultIdentity>,
      fileAt: (path) => ({ getFile: async () => new File([carried.get(path)!.bytes as BlobPart], path) }) as unknown as FileSystemFileHandle,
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
  return {
    root,
    calls,
    held: () => latest!,
    manifest: () => latest!.manifest,
    ask: <Question extends LibraryQuestion>(question: Question) =>
      bridge.invoke('open_vault_library', {
        at: latest!.identity, reader: { nowMs: Date.now(), zone: [{ fromMs: 0, minutes: 0 }], language: 'en' }, question,
      }) as Promise<LibraryAnswer<Question['asks']>>,
    async save(saved) {
      for (const [path, text] of Object.entries(saved)) {
        if (text === null) carried.delete(path);
        else write(path, text);
      }
      await bridge.tellChanges();
    },
    hold(command) {
      const waiting: Array<() => void> = [];
      gates.set(command, waiting);
      return async () => {
        await waitFor(() => {
          if (waiting.length === 0) throw new Error(`Nothing asked ${command} yet`);
        });
        await act(async () => waiting.shift()!());
      };
    },
  };
}

/**
 * Every source and page of `files` as Rust answers them, once each page is judged and each source
 * measured; needs no document, so a Node test can ask.
 */
export async function libraryRowsOf(files: Readonly<Record<string, string>>) {
  const folder = await openLibraryFolder(files);
  const mtimes = new Map((folder.manifest().sources ?? []).map((file) => [file.path, file.mtime] as const));
  let sources: readonly LibrarySource[] = [];
  let pages: readonly LibraryPage[] = [];
  let measured: MeasuredSource[] = [];
  let base: number | null = null;
  for (;;) {
    const reply: LibraryAnswer<'rows'> = await folder.ask({ asks: 'rows', base, measured });
    if (reply.answers !== 'rows') throw new Error('Rust forgot an answer it had just given');
    sources = spliced(sources, reply.sources);
    pages = spliced(pages, reply.pages);
    base = reply.answer;
    measured = reply.unmeasured.map((path) => ({ path, mtime: mtimes.get(path)!, sha256: sha256Of(files[path]!) }));
    if (!reply.isReadingPages && measured.length === 0) return { sources, pages, needsCompile: reply.needsCompile, progress: reply.progress };
  }
}

/** The screen's model of `folder`; `redraw` draws it at the revision held now, or of another folder. */
export function renderLibraryModel(folder: LibraryFolder, { locale = 'en', enabled = true }: { locale?: string; enabled?: boolean } = {}) {
  const props = (shown: LibraryFolder) => ({
    manifest: shown.manifest(), fileHandles: shown.held().fileHandles, vaultRootPath: shown.root, locale, enabled,
  });
  const { result, rerender, unmount } = renderHook(useLibraryModel, { initialProps: props(folder) });
  return { result, unmount, redraw: (shown: LibraryFolder = folder) => rerender(props(shown)) };
}

/** Whether every page is judged and every source's state is known. */
export function isSettled(model: LibraryUiModel): boolean {
  return model.asked !== null && model.structural.unmeasured.length === 0 && model.progress.byState.checking === 0;
}

/** The model of `files` once nothing in it is still being read or measured. */
export async function libraryModelOf(
  files: Readonly<Record<string, string>>,
  options: { locale?: string; unreadable?: readonly string[] } = {},
): Promise<{ model: LibraryUiModel; folder: LibraryFolder }> {
  const folder = await openLibraryFolder(files, options);
  const { result } = renderLibraryModel(folder, options);
  await waitFor(() => {
    if (!isSettled(result.current)) throw new Error('The Library is still being read');
  });
  return { model: result.current, folder };
}
