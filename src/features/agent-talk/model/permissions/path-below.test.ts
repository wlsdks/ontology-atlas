import { expect, it } from 'vitest';

import { foldedSegment } from './path-below';

/** Both sides hold the same list: `folded_name` in Rust answers these alike. */
it('folds a folder name as the disk of a Mac opens it', () => {
  expect(['Organization', 'ORGANIZATION', 'or\u0067anization'].map(foldedSegment)).toEqual(Array(3).fill('organization'));
  expect(foldedSegment('di\ufb00')).toBe('diff');
  expect(foldedSegment('\u017fecret.md')).toBe('secret.md');
  expect(foldedSegment('cafe\u0301')).toBe(foldedSegment('caf\u00e9'));
  expect(foldedSegment('\uff41')).not.toBe('a');
});
