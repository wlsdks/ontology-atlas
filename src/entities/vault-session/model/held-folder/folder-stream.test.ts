import { describe, expect, it, vi } from 'vitest';

import type { DocumentRow, FolderMessage, RowsPart } from '@/shared/lib/open-vault/open-vault-protocol';
import { FolderStream } from './folder-stream';
import type { HeldLists } from './held-lists';

const doc = (slug: string, mtime = 1): DocumentRow => ({
  slug,
  path: `${slug}.md`,
  title: slug,
  tags: [],
  frontmatter: {},
  linksOut: [],
  mtime,
});

const OPEN = 7;
const rows = (revision: number, part: Partial<RowsPart> = {}): FolderMessage => ({ openId: OPEN, revision, type: 'rows', part: 1, parts: 1, ...part });
const changed = (revision: number, part: Partial<RowsPart> = {}): FolderMessage => ({ openId: OPEN, revision, type: 'changed', part: 1, parts: 1, ...part });
const ready = (revision: number): FolderMessage => ({ openId: OPEN, revision, type: 'ready' });

function stream() {
  const settled: Array<{ slugs: string[]; revision: number; ownWrites?: readonly string[] }> = [];
  const arriving: string[][] = [];
  const whole: string[][] = [];
  const resync = vi.fn();
  const failed = vi.fn();
  const slugsOf = (lists: HeldLists) => lists.documents.map((row) => row.slug);
  const folder = new FolderStream(
    {
      progress: () => undefined,
      arriving: (lists) => arriving.push(slugsOf(lists)),
      whole: (lists) => whole.push(slugsOf(lists)),
      settled: (lists, identity, ownWrites) =>
        settled.push({ slugs: slugsOf(lists), revision: identity.revision, ...(ownWrites.length > 0 && { ownWrites }) }),
      failed,
    },
    resync,
  );
  return { folder, settled, arriving, whole, resync, failed };
}

/** A stream holding `a` and `b` at revision 1. */
function opened() {
  const held = stream();
  held.folder.take(rows(1, { documents: [{ position: 0, removed: 0, rows: [doc('a'), doc('b')] }] }));
  held.folder.take(ready(1));
  return held;
}

describe('following one open folder', () => {
  it('names the app\'s own saves once, with the revision that brings them, also after a resync', () => {
    const { folder, settled } = opened();
    const edited = { documents: [{ position: 0, removed: 1, rows: [doc('a', 2)] }] };
    folder.take(changed(2, { part: 1, parts: 2, ...edited }));
    folder.take(changed(2, { part: 2, parts: 2, ownWrites: ['a'] }));
    folder.take(changed(3, edited));
    expect(settled.slice(1).map((told) => told.ownWrites)).toEqual([['a'], undefined]);

    // Revision 4 is missed; 5 names a save, and the folder sent again holds it.
    folder.take(changed(5, { ownWrites: ['b'] }));
    folder.take({ openId: OPEN, revision: 6, type: 'reset' });
    folder.take(rows(6, { documents: [{ position: 0, removed: 0, rows: [doc('a', 2), doc('b', 2)] }], ownWrites: ['b'] }));
    folder.take(ready(6));
    expect(settled.at(-1)).toEqual({ slugs: ['a', 'b'], revision: 6, ownWrites: ['b'] });
  });

  it('shows rows of a first read as they arrive, then the whole folder once', () => {
    const { folder, arriving, settled } = stream();
    folder.take(rows(1, { documents: [{ position: 0, removed: 0, rows: [doc('a')] }] }));
    folder.take(rows(1, { documents: [{ position: 1, removed: 0, rows: [doc('b')] }] }));
    folder.take(ready(1));

    expect(arriving).toEqual([['a'], ['a', 'b']]);
    expect(settled).toEqual([{ slugs: ['a', 'b'], revision: 1 }]);
  });

  it('settles a folder whose rows all come after every note was read, without showing it as arriving', () => {
    const { folder, arriving, whole, settled } = stream();
    const progress = (read: number): FolderMessage => ({ openId: OPEN, revision: 1, type: 'progress', read, total: 2 });
    folder.take(progress(0));
    folder.take(progress(2));
    folder.take(rows(1, { documents: [{ position: 0, removed: 0, rows: [doc('a'), doc('b')] }] }));
    folder.take(ready(1));

    expect(arriving).toEqual([]);
    expect(whole).toEqual([['a', 'b']]);
    expect(settled).toEqual([{ slugs: ['a', 'b'], revision: 1 }]);
  });

  it('keeps showing a read that began arriving as arriving until it settles', () => {
    const { folder, arriving, settled } = stream();
    const progress = (read: number): FolderMessage => ({ openId: OPEN, revision: 1, type: 'progress', read, total: 2 });
    folder.take(progress(0));
    folder.take(rows(1, { documents: [{ position: 0, removed: 0, rows: [doc('a')] }] }));
    folder.take(progress(2));
    folder.take(rows(1, { documents: [{ position: 1, removed: 0, rows: [doc('b')] }] }));
    folder.take(ready(1));

    expect(arriving).toEqual([['a'], ['a', 'b']]);
    expect(settled).toEqual([{ slugs: ['a', 'b'], revision: 1 }]);
  });

  it('applies the parts of one change together once the last arrives', () => {
    const { folder, settled } = opened();
    folder.take(changed(2, { part: 1, parts: 2, documents: [{ position: 0, removed: 1, rows: [] }] }));
    expect(settled).toHaveLength(1);

    folder.take(changed(2, { part: 2, parts: 2, documents: [{ position: 2, removed: 0, rows: [doc('c')] }] }));
    expect(settled.at(-1)).toEqual({ slugs: ['b', 'c'], revision: 2 });
  });

  it('gives a saved note its new time and keeps every other row object', () => {
    const lists: HeldLists[] = [];
    const folder = new FolderStream(
      { progress: () => undefined, arriving: () => undefined, settled: (held) => lists.push(held), failed: () => undefined },
      () => undefined,
    );
    folder.take(rows(1, { documents: [{ position: 0, removed: 0, rows: [doc('a'), doc('b')] }] }));
    folder.take(ready(1));
    folder.take(changed(2, { saved: [[1, 5]] }));

    const [before, after] = lists;
    expect(after!.documents.map((row) => row.mtime)).toEqual([1, 5]);
    expect(after!.documents[0]).toBe(before!.documents[0]);
    expect(after!.concepts).toBe(before!.concepts);
  });

  it('asks for the folder again once when a revision is skipped, and takes the folder Rust resends', () => {
    const { folder, settled, resync } = opened();
    folder.take(changed(3, { documents: [{ position: 0, removed: 1, rows: [] }] }));
    folder.take(changed(4, { documents: [{ position: 0, removed: 1, rows: [] }] }));
    expect(resync).toHaveBeenCalledTimes(1);
    expect(resync).toHaveBeenCalledWith(OPEN);
    expect(settled).toHaveLength(1);

    folder.take({ openId: OPEN, revision: 5, type: 'reset' });
    folder.take(rows(5, { documents: [{ position: 0, removed: 0, rows: [doc('z')] }] }));
    folder.take(ready(5));
    folder.take(changed(6, { documents: [{ position: 1, removed: 0, rows: [doc('y')] }] }));

    expect(settled.slice(1)).toEqual([
      { slugs: ['z'], revision: 5 },
      { slugs: ['z', 'y'], revision: 6 },
    ]);
  });

  it('asks for the folder again when a change does not fit the rows held', () => {
    const { folder, settled, resync } = opened();
    folder.take(changed(2, { documents: [{ position: 0, removed: 9, rows: [] }] }));

    expect(resync).toHaveBeenCalledTimes(1);
    expect(settled).toHaveLength(1);
  });

  it('drops the messages of another open and every message once closed', () => {
    const { folder, settled } = opened();
    folder.take({ ...changed(2, { documents: [{ position: 0, removed: 1, rows: [] }] }), openId: OPEN + 1 });
    folder.close();
    folder.take(changed(2, { documents: [{ position: 0, removed: 1, rows: [] }] }));

    expect(settled).toHaveLength(1);
  });

  it('reports a folder Rust can no longer read', () => {
    const { folder, failed } = opened();
    folder.take({ openId: OPEN, revision: 1, type: 'failed', error: 'folder-gone' });

    expect(failed).toHaveBeenCalledWith('folder-gone');
  });
});
