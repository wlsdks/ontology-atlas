import { describe, expect, it } from 'vitest';

import { folderNameProblem, uniqueFolderName } from './folder-name';

describe('a typed folder name', () => {
  it('accepts words, spaces and CJK', () => {
    expect(folderNameProblem('claims engagement')).toBeNull();
    expect(folderNameProblem('고객 조직')).toBeNull();
  });

  it('refuses what cannot be a folder', () => {
    expect(folderNameProblem('   ')).toBe('empty');
    expect(folderNameProblem('.hidden')).toBe('dot');
    expect(folderNameProblem('a/b')).toBe('character');
    expect(folderNameProblem('a:b')).toBe('character');
    expect(folderNameProblem('x'.repeat(81))).toBe('long');
  });
});

describe('a free folder name', () => {
  it('keeps a name nobody holds and numbers one that is taken', () => {
    expect(uniqueFolderName(['other'], 'my-ontology')).toBe('my-ontology');
    expect(uniqueFolderName(['my-ontology', 'my-ontology-2'], 'my-ontology')).toBe('my-ontology-3');
  });
});
