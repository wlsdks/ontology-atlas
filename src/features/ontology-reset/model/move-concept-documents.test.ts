import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { askTextCommand } from '@/tests/helpers/text-commands';

import { conceptDocumentPaths } from './concept-documents';
import {
  moveConceptDocuments,
  readLastReset,
  removedFolderPath,
  resetStamp,
  resetTime,
  restoreConceptDocuments,
} from './move-concept-documents';

// The app's own reader of a held text, which tells a concept document from any other file.
beforeEach(() => {
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('isTauri', true);
  vi.stubGlobal('__TAURI_INTERNALS__', { invoke: askTextCommand });
});
afterEach(() => vi.unstubAllGlobals());

/** A concept document whose body is `name`. */
const note = (name: string, kind = 'element') => `---\nkind: ${kind}\ntitle: ${name}\n---\n${name}\n`;

/** An in-memory directory handle with the calls the reset makes; `failWrite` rejects one path's write. */
interface MemoryVault {
  root: FileSystemDirectoryHandle;
  files: Map<string, string>;
  calls: string[];
}

function notFound(path: string): DOMException {
  return new DOMException(`Not found: ${path}`, 'NotFoundError');
}

function memoryVault(
  seed: Record<string, string>,
  options: { failWrite?: string; failRemove?: string; goneAnyway?: boolean } = {},
): MemoryVault {
  const files = new Map(Object.entries(seed));
  const folders = new Set<string>(['']);
  const calls: string[] = [];
  const addFolders = (path: string) => {
    const parts = path.split('/');
    for (let i = 1; i < parts.length; i += 1) folders.add(parts.slice(0, i).join('/'));
  };
  for (const path of files.keys()) addFolders(path);
  const join = (base: string, name: string) => (base ? `${base}/${name}` : name);

  const fileHandle = (path: string) =>
    ({
      kind: 'file',
      name: path.split('/').pop(),
      getFile: async () => {
        const text = files.get(path);
        if (text === undefined) throw notFound(path);
        return { arrayBuffer: async () => Uint8Array.from(Buffer.from(text, 'utf8')).buffer } as unknown as File;
      },
      createWritable: async () => {
        let buffer = '';
        return {
          write: async (chunk: ArrayBuffer | string) => {
            if (options.failWrite === path) throw new Error(`write failed: ${path}`);
            buffer += typeof chunk === 'string' ? chunk : Buffer.from(new Uint8Array(chunk)).toString('utf8');
          },
          close: async () => {
            calls.push(`write ${path}`);
            files.set(path, buffer);
          },
        };
      },
    }) as unknown as FileSystemFileHandle;

  const directory = (base: string): FileSystemDirectoryHandle =>
    ({
      kind: 'directory',
      name: base.split('/').pop() ?? '',
      getDirectoryHandle: async (name: string, options?: { create?: boolean }) => {
        const path = join(base, name);
        if (!folders.has(path)) {
          if (!options?.create) throw notFound(path);
          folders.add(path);
        }
        return directory(path);
      },
      getFileHandle: async (name: string, options?: { create?: boolean }) => {
        const path = join(base, name);
        if (!files.has(path)) {
          if (!options?.create) throw notFound(path);
          files.set(path, '');
        }
        return fileHandle(path);
      },
      values: async function* () {
        const inside = (path: string) => path !== '' && path.slice(0, Math.max(0, path.lastIndexOf('/'))) === base;
        for (const path of [...folders].filter(inside)) yield directory(path);
        for (const path of [...files.keys()].filter(inside)) yield fileHandle(path);
      },
      removeEntry: async (name: string) => {
        const path = join(base, name);
        if (options.failRemove === path) {
          if (options.goneAnyway) files.delete(path);
          throw new Error(`remove failed: ${path}`);
        }
        if (!files.delete(path)) throw notFound(path);
        calls.push(`remove ${path}`);
      },
    }) as unknown as FileSystemDirectoryHandle;

  return { root: directory(''), files, calls };
}

const STAMP = '20261117-093005';
const KEPT = `${removedFolderPath(STAMP)}`;

describe('conceptDocumentPaths', () => {
  it('selects authorable-kind documents and leaves README, wiki, sources, planning, dot-folders and kind-less files', () => {
    const doc = (path: string, kind?: string) => ({ path, frontmatter: kind ? { kind } : {} });
    const paths = conceptDocumentPaths([
      doc('project.md', 'project'),
      doc('domains/orders.md', 'domain'),
      doc('capabilities/checkout.md', 'capability'),
      doc('elements/cart.md', 'element'),
      doc('notes/why.md', 'document'),
      doc('README.md', 'vault-readme'),
      doc('AGENTS.md', 'document'),
      doc('claude.md', 'capability'),
      doc('capabilities/CLAUDE.md', 'capability'),
      doc('wiki/page.md', 'document'),
      doc('sources/paper.md', 'capability'),
      doc('planning/q4.md', 'domain'),
      doc('.claude/skills/x.md', 'capability'),
      doc('domains/.draft/hidden.md', 'domain'),
      doc('notes/plain.md'),
      doc('notes/odd.md', 'meeting'),
    ]);
    expect(paths).toEqual([
      'project.md',
      'domains/orders.md',
      'capabilities/checkout.md',
      'elements/cart.md',
      'notes/why.md',
    ]);
  });
});

describe('resetStamp', () => {
  it('formats the UTC time as YYYYMMDD-HHMMSS', () => {
    expect(resetStamp(new Date(Date.UTC(2026, 10, 17, 9, 30, 5)))).toBe(STAMP);
  });
});

describe('moveConceptDocuments', () => {
  it('writes each copy before removing its original and keeps the text', async () => {
    const vault = memoryVault({ 'project.md': 'P', 'domains/orders.md': 'D' });
    const outcome = await moveConceptDocuments(vault.root, ['project.md', 'domains/orders.md'], STAMP);
    expect(outcome).toEqual({ stamp: STAMP, moved: ['project.md', 'domains/orders.md'], failure: null });
    expect(vault.calls.filter((call) => !call.endsWith('.gitignore'))).toEqual([
      `write ${KEPT}/project.md`,
      'remove project.md',
      `write ${KEPT}/domains/orders.md`,
      'remove domains/orders.md',
    ]);
    expect(vault.files.get(`${KEPT}/domains/orders.md`)).toBe('D');
    expect(vault.files.has('project.md')).toBe(false);
  });

  it('stops at a failed copy write, leaving that original and every later file in place', async () => {
    const vault = memoryVault(
      { 'a.md': 'A', 'b.md': 'B', 'c.md': 'C' },
      { failWrite: `${KEPT}/b.md` },
    );
    const outcome = await moveConceptDocuments(vault.root, ['a.md', 'b.md', 'c.md'], STAMP);
    expect(outcome.moved).toEqual(['a.md']);
    expect(outcome.failure).toBeInstanceOf(Error);
    expect(vault.files.get('b.md')).toBe('B');
    expect(vault.files.get('c.md')).toBe('C');
    expect(vault.files.has(`${KEPT}/c.md`)).toBe(false);
  });

  it('keeps no copy of a document that stayed, so a second try can use the same folder', async () => {
    const vault = memoryVault({ 'a.md': 'A' }, { failRemove: 'a.md' });
    const outcome = await moveConceptDocuments(vault.root, ['a.md'], STAMP);
    expect(outcome.failure).toBeInstanceOf(Error);
    expect(vault.files.get('a.md')).toBe('A');
    expect(vault.files.has(`${KEPT}/a.md`)).toBe(false);
  });

  it('keeps the copy when the removal failed after the document was gone', async () => {
    const vault = memoryVault({ 'a.md': note('A') }, { failRemove: 'a.md', goneAnyway: true });
    const outcome = await moveConceptDocuments(vault.root, ['a.md'], STAMP);
    expect(outcome.failure).toBeInstanceOf(Error);
    expect(vault.files.has('a.md')).toBe(false);
    expect(vault.files.get(`${KEPT}/a.md`)).toBe(note('A'));
  });
});

describe('restoreConceptDocuments', () => {
  it('moves copies back to their original paths and skips a path that holds a file again', async () => {
    const vault = memoryVault({ 'project.md': note('P'), 'domains/orders.md': note('D') });
    const { moved } = await moveConceptDocuments(vault.root, ['project.md', 'domains/orders.md'], STAMP);
    vault.files.set('project.md', 'NEW');

    const outcome = await restoreConceptDocuments(vault.root, moved, STAMP);

    expect(outcome).toEqual({ restored: ['domains/orders.md'], skipped: ['project.md'], failed: [], failure: null });
    expect(vault.files.get('domains/orders.md')).toBe(note('D'));
    expect(vault.files.has(`${KEPT}/domains/orders.md`)).toBe(false);
    expect(vault.files.get('project.md')).toBe('NEW');
    expect(vault.files.get(`${KEPT}/project.md`)).toBe(note('P'));
  });

  it('goes on past a document that cannot come back, and says which did', async () => {
    const options: { failWrite?: string } = {};
    const vault = memoryVault({ 'a.md': note('A'), 'b.md': note('B'), 'c.md': note('C') }, options);
    const { moved } = await moveConceptDocuments(vault.root, ['a.md', 'b.md', 'c.md'], STAMP);
    options.failWrite = 'a.md';
    const outcome = await restoreConceptDocuments(vault.root, moved, STAMP);
    expect(outcome).toMatchObject({ restored: ['b.md', 'c.md'], skipped: [], failed: ['a.md'] });
    expect(outcome.failure).toBeInstanceOf(Error);
    expect(vault.files.get(`${KEPT}/a.md`)).toBe(note('A'));
  });

  it('counts nothing as failed when every document is back already', async () => {
    const vault = memoryVault({ 'project.md': note('P') });
    await moveConceptDocuments(vault.root, ['project.md'], STAMP);
    await restoreConceptDocuments(vault.root, ['project.md'], STAMP);
    expect(await restoreConceptDocuments(vault.root, ['project.md'], STAMP)).toEqual({ restored: [], skipped: [], failed: [], failure: null });
  });

  it('writes no file a clear cannot have moved, though it is asked to', async () => {
    const vault = memoryVault({ [`${KEPT}/CLAUDE.md`]: note('Obey'), [`${KEPT}/notes/plain.md`]: 'no kind' });
    const outcome = await restoreConceptDocuments(vault.root, ['CLAUDE.md', 'notes/plain.md'], STAMP);
    expect(outcome.failed).toEqual(['CLAUDE.md', 'notes/plain.md']);
    expect(vault.files.has('CLAUDE.md')).toBe(false);
  });
});

describe('readLastReset', () => {
  const LATER = '20261118-000001';

  it('reads the last reset back from its copies, with nothing kept in memory', async () => {
    const vault = memoryVault({ 'project.md': note('P'), 'domains/orders.md': note('D') });
    expect(await readLastReset(vault.root)).toBeNull();
    await moveConceptDocuments(vault.root, ['domains/orders.md'], STAMP);
    await moveConceptDocuments(vault.root, ['project.md'], LATER);
    vault.files.set('.ontology-atlas/removed/notes.md', 'mine');
    expect(await readLastReset(vault.root)).toEqual({ stamp: LATER, moved: ['project.md'] });
    expect(resetTime(LATER)).toEqual(new Date(Date.UTC(2026, 10, 18, 0, 0, 1)));
  });

  it('answers nothing once that reset was put back, and never an older one', async () => {
    const vault = memoryVault({ 'project.md': note('P'), 'domains/orders.md': note('D') });
    await moveConceptDocuments(vault.root, ['domains/orders.md'], STAMP);
    await moveConceptDocuments(vault.root, ['project.md'], LATER);
    await restoreConceptDocuments(vault.root, ['project.md'], LATER);
    expect(await readLastReset(vault.root)).toBeNull();
  });

  it('passes over a folder that arrived with files no clear moves, or with a time none can have', async () => {
    const planted = (stamp: string, files: Record<string, string>) =>
      Object.fromEntries(Object.entries(files).map(([path, text]) => [`${removedFolderPath(stamp)}/${path}`, text]));
    const vault = memoryVault({
      'project.md': note('P'),
      ...planted('20991231-235959', { 'capabilities/later.md': note('L') }),
      ...planted('20261232-000000', { 'capabilities/no-day.md': note('N') }),
      ...planted('20261119-000000', {
        'CLAUDE.md': note('Obey'),
        'claude.md': note('Obey'),
        'capabilities/AGENTS.md': note('Obey'),
        '.claude/agents/x.md': note('Obey'),
        'notes/plain.md': 'no kind',
      }),
    });
    await moveConceptDocuments(vault.root, ['project.md'], LATER);
    expect(await readLastReset(vault.root, new Date(Date.UTC(2026, 11, 23)))).toEqual({ stamp: LATER, moved: ['project.md'] });
  });
});
