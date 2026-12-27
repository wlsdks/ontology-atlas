import { describe, expect, it } from 'vitest';

import type { LineSpacing } from '@/shared/lib/preferences/terminal-preferences';

import { lineHeightOf, rowHeightOf, wholeLetterSize } from './row-height';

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

describe('wholeLetterSize', () => {
  // As measured on Linux: the size, and the width of its letter.
  it.each([[14, 6.999969482421875], [18, 8.99993896484375], [20, 9.999984741210938], [24, 11.999969482421875]])('gives a letter of %dpx that measures %d its whole pixels', (size, width) => {
    const asked = wholeLetterSize(width, size, 1);
    expect(Math.floor((width * asked) / size)).toBe(size / 2);
    expect(asked - size, 'a size Linux can draw').toBe(1 / 64);
  });

  it('leaves every other size as it is', () => {
    for (const [size, width, ratio] of [[14, 7, 1], [14, 7, 2], [13, 6.5, 1], [12, 6.0000457763671875, 1], [14, 8.39996337890625, 1], [20, 11.95, 1], [14, 0, 1]] as const) {
      expect(wholeLetterSize(width, size, ratio)).toBe(size);
    }
  });
});
