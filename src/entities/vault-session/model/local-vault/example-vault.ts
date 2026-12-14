import type { VaultManifest } from '@/entities/docs-vault';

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

export interface ExampleVault {
  manifest: VaultManifest;
  fileHandles: Map<string, FileSystemFileHandle>;
}

/**
 * The bundled sample as an open folder's manifest and file map. Each path reads as the folder's own
 * (`<slug>.md`), each file's date is its document's `updatedAt`, and each file reads the bundled
 * text and refuses every write. Nothing is copied anywhere: the text stays in the loaded chunk.
 */
export function exampleVault(source: ExampleSource): ExampleVault {
  const fileHandles = new Map<string, FileSystemFileHandle>();
  const docs = source.manifest.docs.map((doc) => {
    const parsed = Date.parse(doc.updatedAt);
    const mtime = Number.isNaN(parsed) ? 0 : parsed;
    const text = source.content[doc.slug];
    if (text !== undefined) {
      fileHandles.set(doc.slug, readOnlyFile(`${doc.slug.split('/').at(-1)}.md`, text, mtime));
    }
    return { ...doc, path: `${doc.slug}.md`, mtime };
  });
  return { manifest: { ...source.manifest, docs }, fileHandles };
}
