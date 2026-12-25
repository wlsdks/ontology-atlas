import { describe, expect, it } from 'vitest';

import { listedFiles, shownBody } from './start-body';

describe('shownBody', () => {
  it('keeps the start body while a reading that began without a document writes its first ones', () => {
    const reading = { fromEmpty: true };
    expect(shownBody({ hasDocuments: false, waiting: 2, reading })).toBe('sources');
    expect(shownBody({ hasDocuments: true, waiting: 1, reading })).toBe('sources');
    // Every sent file is cited by now, and nothing else waits.
    expect(shownBody({ hasDocuments: true, waiting: 0, reading })).toBe('sources');
    expect(shownBody({ hasDocuments: true, waiting: 1, reading: null })).toBe('rows');
  });

  it('keeps the list of a folder with documents while more is read', () => {
    expect(shownBody({ hasDocuments: true, waiting: 2, reading: { fromEmpty: false } })).toBe('rows');
  });

  it('tells a folder with files from one with nothing', () => {
    expect(shownBody({ hasDocuments: false, waiting: 0, reading: null })).toBe('empty');
    expect(shownBody({ hasDocuments: false, waiting: 1, reading: null })).toBe('sources');
  });
});

describe('listedFiles', () => {
  it('names the sent files in their order and what waits after them, each once', () => {
    expect(listedFiles(['b', 'a'], ['a', 'b', 'c'])).toEqual(['b', 'a', 'c']);
    // A sent file that a document cites already waits no more, and keeps its place.
    expect(listedFiles(['b', 'a'], ['a', 'c'])).toEqual(['b', 'a', 'c']);
  });

  it('knows a Korean name in either form', () => {
    const name = 'sources/회의.md';
    expect(listedFiles([name.normalize('NFD')], [name.normalize('NFC')])).toEqual([name.normalize('NFD')]);
  });
});
