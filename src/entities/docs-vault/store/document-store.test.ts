import { describe, expect, it } from 'vitest';
import type { DocumentRef, VaultDocDetail } from './document-detail';
import { NOTES_PER_QUESTION_MAX } from '@/shared/lib/open-vault/validation-protocol';

import { createDocumentStore } from './document-store';

function countingReader() {
  const calls: string[][] = [];
  return {
    calls,
    filesRead: () => calls.reduce((sum, call) => sum + call.length, 0),
    read: async (docs: readonly DocumentRef[]) => {
      calls.push(docs.map((doc) => doc.path));
      return docs.map((doc): VaultDocDetail => ({ headings: [], excerpt: `${doc.slug} at ${doc.mtime}`, wordCount: 3 }));
    },
  };
}

const ref = (slug: string, mtime = 1): DocumentRef => ({ slug, path: `${slug}.md`, mtime });

describe('createDocumentStore', () => {
  it('asks nothing for a second detail at the same stamp, and one note at a changed stamp', async () => {
    const { read, filesRead } = countingReader();
    const store = createDocumentStore();
    const [first] = await store.details([ref('a')], read);
    expect(first?.excerpt).toBe('a at 1');
    await store.details([ref('a')], read);
    expect(filesRead()).toBe(1);
    const [edited] = await store.details([ref('a', 2)], read);
    expect(filesRead()).toBe(2);
    expect(edited?.excerpt).toBe('a at 2');
  });

  it('answers 200 documents in at most 4 questions of at most 64 notes', async () => {
    const { read, calls } = countingReader();
    const docs = Array.from({ length: 200 }, (_, index) => ref(`doc-${index}`));
    const answers = await createDocumentStore().details(docs, read);
    expect(calls.length).toBeLessThanOrEqual(4);
    expect(Math.max(...calls.map((call) => call.length))).toBeLessThanOrEqual(NOTES_PER_QUESTION_MAX);
    expect(answers.map((detail) => detail?.excerpt)).toEqual(docs.map((doc) => `${doc.slug} at 1`));
  });

  it('joins a question already in flight instead of asking for the note again', async () => {
    const { read, filesRead } = countingReader();
    const store = createDocumentStore();
    await Promise.all([store.details([ref('a')], read), store.details([ref('a'), ref('a'), ref('b')], read)]);
    expect(filesRead()).toBe(2);
  });

  it('keeps only the most recent details up to its capacity', async () => {
    const { read } = countingReader();
    const store = createDocumentStore(2);
    await store.details([ref('a'), ref('b'), ref('c')], read);
    expect(store.peek(ref('a'))).toBeUndefined();
    expect(store.peek(ref('c'))).toBeDefined();
  });

  it('answers null for a note that cannot be read or a question refused, and keeps nothing for it', async () => {
    const store = createDocumentStore();
    expect(await store.details([ref('gone')], async (docs) => docs.map(() => null))).toEqual([null]);
    expect(store.peek(ref('gone'))).toBeUndefined();
    expect(await store.details([ref('gone')], async () => { throw new Error('stale-open'); })).toEqual([null]);
    expect(await store.details([ref('gone')], countingReader().read)).toEqual([expect.objectContaining({ excerpt: 'gone at 1' })]);
  });
});
