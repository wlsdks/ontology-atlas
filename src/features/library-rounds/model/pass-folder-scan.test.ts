import { describe, expect, it } from 'vitest';

import { WIKI_PAGE_TEMPLATE } from '@/shared/lib/library/wiki-page-schema';

import { readOrMissing, readPassPages } from './pass-folder-scan';

const DRAFT = WIKI_PAGE_TEMPLATE.replace(/sources\/<file>/g, 'sources/plan.pdf');
const NODE = '---\nkind: capability\ntitle: Checkout\n---\nA cart becomes an order.\n';
const notFound = () => Object.assign(new Error('not found'), { name: 'NotFoundError' });

describe('the pages a pass reads', () => {
  it('reads the files on disk under wiki/, and none through a linked wiki folder', async () => {
    const files: Record<string, string> = { 'wiki/plan.md': DRAFT, 'wiki/team/checkout.md': NODE, 'wiki/.trash/old.md': 'x', 'wiki/logo.png': 'png', 'sources/team/notes.md': 'n', 'notes.md': 'y' };
    const dir = (prefix: string): unknown => ({
      kind: 'directory',
      getDirectoryHandle: async (name: string) => {
        if (!Object.keys(files).some((path) => path.startsWith(`${prefix}${name}/`))) throw notFound();
        return dir(`${prefix}${name}/`);
      },
      entries: async function* () {
        const names = new Set(Object.keys(files).filter((path) => path.startsWith(prefix)).map((path) => path.slice(prefix.length).split('/')[0]));
        for (const name of names) {
          const nested = Object.keys(files).some((path) => path.startsWith(`${prefix}${name}/`));
          yield [name, nested ? dir(`${prefix}${name}/`) : { kind: 'file', getFile: async () => ({ text: async () => files[`${prefix}${name}`] }) }];
        }
      },
    });
    const read = (links: string[], vault = dir('')) => readPassPages(vault as FileSystemDirectoryHandle, async () => links);
    expect(await read([])).toEqual([{ path: 'wiki/plan.md', text: DRAFT }, { path: 'wiki/team/checkout.md', text: NODE }]);
    expect(await read(['Wiki'])).toEqual([]);
    expect(await read([], { getDirectoryHandle: async () => { throw notFound(); } })).toEqual([]);
  });

  it('reads a file that is not there as missing, and any other read failure as a failure', async () => {
    const missing = Object.assign(new Error('gone'), { name: 'NotFoundError' });
    const vault = {
      getDirectoryHandle: async () => vault,
      getFileHandle: async (name: string) => {
        if (name === 'gone.md') throw missing;
        return {};
      },
    } as unknown as FileSystemDirectoryHandle;
    const read = readOrMissing(vault, async () => {
      throw 'No such file or directory (os error 2)';
    });
    await expect(read('wiki/gone.md')).resolves.toBeNull();
    await expect(read('wiki/here.md')).rejects.toBe('No such file or directory (os error 2)');
  });
});
