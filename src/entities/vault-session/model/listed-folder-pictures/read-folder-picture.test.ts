import { describe, expect, it, vi } from 'vitest';
import { readFolderContents } from '@/shared/lib/vault-folder/map-summary/folder-contents';
import {
  FOLDER_PICTURE_MAX_BYTES,
  FOLDER_PICTURE_MAX_DOCUMENTS,
  FOLDER_PICTURE_READ_BATCH,
  readFolderPicture,
  type FolderPictureIo,
} from './read-folder-picture';

/** A folder as the app's walk and batch read answer it, counting every bridge call. */
function fakeFolder(files: Record<string, string>, { truncated = false, sizes = {} as Record<string, number> } = {}) {
  const calls = { walk: 0, readTexts: 0, paths: [] as string[] };
  const io: FolderPictureIo = {
    walk: vi.fn(async () => {
      calls.walk += 1;
      return {
        truncated,
        entries: Object.keys(files).map((relativePath) => ({ relativePath, lastModified: 1, size: sizes[relativePath] ?? files[relativePath].length })),
      };
    }),
    readTexts: vi.fn(async (_root: string, paths: readonly string[]) => {
      calls.readTexts += 1;
      calls.paths.push(...paths);
      return paths.map((relativePath) => ({ relativePath, text: files[relativePath] ?? null, lastModified: 1, error: null }));
    }),
    pause: async () => {},
  };
  return { io, calls };
}

const PROJECT = '---\nkind: project\ntitle: Shop\n---\n\n# Ignored heading\n';
const DOMAIN = '---\nkind: domain\ndomain: project\n---\n\n# Checkout\n\nBody text with [[links]].\n';

describe('readFolderPicture', () => {
  it('reads each document once and draws the picture a full read of the same files draws', async () => {
    const files = { 'project.md': PROJECT, 'domains/checkout.md': DOMAIN, 'notes/plain.md': 'no frontmatter', 'sources/raw.md': '---\nkind: domain\n---\n', 'logo.png': 'x' };
    const { io, calls } = fakeFolder(files);

    const read = await readFolderPicture('/vault', { stopped: () => false, io });

    expect(read.outcome).toBe('read');
    // `sources/` is listed by the walk but never read, an image is never read.
    expect(calls.paths.toSorted()).toEqual(['domains/checkout.md', 'notes/plain.md', 'project.md']);
    // What the app's reader makes of the same three notes: the frontmatter title, else the first heading.
    const fullRead = [
      { slug: 'project', title: 'Shop', frontmatter: { kind: 'project', title: 'Shop' } },
      { slug: 'domains/checkout', title: 'Checkout', frontmatter: { kind: 'domain', domain: 'project' } },
      { slug: 'notes/plain', title: 'plain', frontmatter: {} },
    ];
    expect(read.outcome === 'read' && read.contents).toEqual(readFolderContents(fullRead));
    expect(read.outcome === 'read' && read.contents.conceptCount).toBe(2);
  });

  it('makes one walk and one read per batch of documents', async () => {
    const files = Object.fromEntries(Array.from({ length: 150 }, (_, index) => [`c/${index}.md`, '---\nkind: capability\n---\n']));
    const { io, calls } = fakeFolder(files);

    const read = await readFolderPicture('/vault', { stopped: () => false, io });

    expect(calls.walk).toBe(1);
    expect(calls.readTexts).toBe(Math.ceil(150 / FOLDER_PICTURE_READ_BATCH));
    expect(read.work).toEqual({ nativeCalls: 1 + Math.ceil(150 / FOLDER_PICTURE_READ_BATCH), documents: 150, bytes: 150 * files['c/0.md'].length });
  });

  it.each([
    ['too many documents', Object.fromEntries(Array.from({ length: FOLDER_PICTURE_MAX_DOCUMENTS + 1 }, (_, index) => [`n/${index}.md`, 'x'])), {}],
    ['too many bytes', { 'big.md': 'x' }, { sizes: { 'big.md': FOLDER_PICTURE_MAX_BYTES + 1 } }],
    ['a walk the app cut short', { 'a.md': 'x' }, { truncated: true }],
  ] as const)('falls back without reading a byte for %s', async (_case, files, options) => {
    const { io, calls } = fakeFolder(files as Record<string, string>, options);

    const read = await readFolderPicture('/vault', { stopped: () => false, io });

    expect(read.outcome).toBe('over-cap');
    expect(calls.readTexts).toBe(0);
  });

  it('reports a folder the app holds no grant for, and never reads it', async () => {
    const { io, calls } = fakeFolder({ 'a.md': PROJECT });
    vi.mocked(io.walk).mockRejectedValueOnce(new Error('vault-root-not-granted'));

    const read = await readFolderPicture('/vault', { stopped: () => false, io });

    expect(read.outcome).toBe('ungranted');
    expect(calls.readTexts).toBe(0);
  });

  it('stops between batches once told to, with nothing to write', async () => {
    const files = Object.fromEntries(Array.from({ length: 200 }, (_, index) => [`c/${index}.md`, 'x']));
    const { io, calls } = fakeFolder(files);
    let stop = false;
    vi.mocked(io.readTexts).mockImplementationOnce(async (_root, paths) => {
      calls.readTexts += 1;
      stop = true;
      return paths.map((relativePath) => ({ relativePath, text: 'x', lastModified: 1, error: null }));
    });

    const read = await readFolderPicture('/vault', { stopped: () => stop, io });

    expect(read.outcome).toBe('stopped');
    expect(calls.readTexts).toBe(1);
  });
});
