import { describe, expect, it } from 'vitest';
import { createFolderMemory } from './folder-memory';

const folderOf = (count: number) => Array.from({ length: count }, (_, at) => ({ at }));

describe('createFolderMemory', () => {
  it('finds the folder again after any one file changed, was added or was removed', () => {
    const documents = folderOf(9);
    const versions = documents.flatMap((document, at) => [
      documents.with(at, { ...document }),
      documents.toSpliced(at, 0, { at: -1 }),
      documents.toSpliced(at, 1),
    ]);
    for (const version of versions) {
      const memory = createFolderMemory<{ name: string }>();
      memory.keep(documents, { name: 'before' });
      expect(memory.last(version)).toEqual({ name: 'before' });
    }
  });

  it('keeps two folders apart, and a copy of a folder is another folder', () => {
    const memory = createFolderMemory<{ name: string }>();
    const [first, second] = [folderOf(5), folderOf(5)];
    memory.keep(first, { name: 'first' });
    expect(memory.last(second)).toBeUndefined();
    expect(memory.last(structuredClone(first))).toBeUndefined();
    memory.keep(second, { name: 'second' });
    expect(memory.last(first)).toEqual({ name: 'first' });
    expect(memory.last([])).toBeUndefined();
  });

  it('answers a document that left the folder with the folder\'s newest value, never an old one', () => {
    const memory = createFolderMemory<{ revision: number }>();
    const documents = folderOf(5);
    memory.keep(documents, { revision: 1 });
    const gone = documents[2];
    memory.keep(documents.toSpliced(2, 1), { revision: 2 });
    expect(memory.last([gone])).toEqual({ revision: 2 });
  });
});
