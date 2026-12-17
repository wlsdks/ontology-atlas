import type { VaultManifest } from '@/entities/docs-vault';
import { startOpenVaultOfFiles, type SentVaultFile } from '@/shared/lib/open-vault/tauri-open-vault';
import type { HeldSource } from '../held-folder/held-open';

/** How a press of the example ended: opened, not fetched, or overtaken by a folder chosen after it. */
export type ExampleOpening = 'opened' | 'missing' | 'superseded';

/** A write asked of the bundled example, which has no folder behind it. */
export class ExampleReadOnlyError extends Error {
  constructor() {
    super('The example is read only: open your own folder to write.');
    this.name = 'ExampleReadOnlyError';
  }
}

function readOnlyFile(name: string, text: string, lastModified: number): FileSystemFileHandle {
  const refuse = () => Promise.reject(new ExampleReadOnlyError());
  const handle = {
    kind: 'file' as const,
    name,
    getFile: () => Promise.resolve(new File([text], name, { type: 'text/markdown', lastModified })),
    createWritable: refuse,
    createSyncAccessHandle: refuse,
    isSameEntry: (other: FileSystemHandle) => Promise.resolve(other === (handle as unknown as FileSystemHandle)),
    queryPermission: ({ mode }: { mode?: 'read' | 'readwrite' } = {}) =>
      Promise.resolve(mode === 'readwrite' ? 'denied' : 'granted'),
    requestPermission: ({ mode }: { mode?: 'read' | 'readwrite' } = {}) =>
      Promise.resolve(mode === 'readwrite' ? 'denied' : 'granted'),
  };
  return handle as unknown as FileSystemFileHandle;
}

/** What the example reads from a bundled sample: its manifest and each document's text by slug. */
export interface ExampleSource {
  manifest: VaultManifest;
  content: Record<string, string>;
}

/** UTF-8 bytes of `text` as base64, as `open_vault_start` takes a sent file. */
function base64Of(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(binary);
}

/** The files of the bundled sample as Rust takes them, and the read-only file each path opens. */
export interface ExampleFiles {
  files: SentVaultFile[];
  handles: Map<string, FileSystemFileHandle>;
}

/**
 * Each path reads as the folder's own (`<slug>.md`), each file's date is its document's
 * `updatedAt`, and each file the screens open reads the bundled text and refuses every write.
 * Nothing is copied to disk by the page: the text stays in the loaded chunk.
 */
export function exampleFiles(source: ExampleSource): ExampleFiles {
  const files: SentVaultFile[] = [];
  const handles = new Map<string, FileSystemFileHandle>();
  for (const doc of source.manifest.docs) {
    const text = source.content[doc.slug];
    if (text === undefined) continue;
    const parsed = Date.parse(doc.updatedAt);
    const mtimeMs = Number.isNaN(parsed) ? 0 : parsed;
    const path = `${doc.slug}.md`;
    files.push({ relativePath: path, mtimeMs, bytes: base64Of(text) });
    handles.set(path, readOnlyFile(`${doc.slug.split('/').at(-1)}.md`, text, mtimeMs));
  }
  return { files, handles };
}

/** The bundled sample as an open Rust reads, so the example is read by the same code as any folder. */
export function exampleSource(source: ExampleSource): HeldSource {
  const { files, handles } = exampleFiles(source);
  return {
    name: source.manifest.tree.name,
    start: (onMessage) => startOpenVaultOfFiles(files, onMessage),
    fileAt: (path) => handles.get(path) ?? null,
  };
}
