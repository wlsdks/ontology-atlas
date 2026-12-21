import { describe, expect, it } from 'vitest';
import { folderName } from './work-tracks';

describe('folderName', () => {
  it('names a path by its last folder on either separator', () => {
    expect(folderName('/Users/me/dev/atlas')).toBe('atlas');
    expect(folderName('/Users/me/dev/atlas/')).toBe('atlas');
    expect(folderName('C:\\dev\\atlas')).toBe('atlas');
    expect(folderName('atlas')).toBe('atlas');
  });
});
