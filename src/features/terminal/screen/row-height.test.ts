import { describe, expect, it } from 'vitest';

import type { LineSpacing } from '@/shared/lib/preferences/terminal-preferences';

import { lineHeightOf, rowHeightOf } from './row-height';

const rowOf = (letter: number, size: number, ratio: number, spacing: LineSpacing = 'normal') => rowHeightOf(letter, size, ratio, spacing);

describe('lineHeightOf', () => {
  it.each([1, 1.25, 1.5, 2, 3])('gives every font that fits it the same row, at every size, at a pixel ratio of %d', (ratio) => {
    for (let size = 9; size <= 28; size += 1) {
      for (const perSize of [1.05, 1.16, 1.2]) expect(rowOf(size * perSize, size, ratio)).toBe(Math.round(size * 1.29 * ratio));
    }
  });

  it('stands the usual 14px letters on 18px', () => {
    for (const ratio of [1, 2, 3]) expect(rowOf(14 * 1.16, 14, ratio)).toBe(18 * ratio);
  });

  it('stands them closer or further apart', () => {
    for (const ratio of [1, 2, 3]) {
      const rows = (['tight', 'normal', 'wide'] as const).map((spacing) => rowOf(14 * 1.1, 14, ratio, spacing));
      expect(rows).toEqual([1.15, 1.29, 1.5].map((share) => Math.round(14 * share * ratio)));
    }
  });

  it('stands letters as tall as a normal row no closer when tight is asked for', () => {
    expect(lineHeightOf(18, 14, 2, 'tight')).not.toBe(lineHeightOf(18, 14, 2, 'normal'));
    expect(rowOf(18, 14, 2, 'tight')).toBe(rowOf(18, 14, 2));
  });

  it('never cuts a letter that is taller than the row', () => {
    expect(lineHeightOf(40, 13, 2, 'normal')).toBe(1);
  });
});
