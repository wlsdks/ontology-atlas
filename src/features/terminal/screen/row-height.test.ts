import { describe, expect, it } from 'vitest';

import { lineHeightOf } from './row-height';

/** What the library makes of it, in device pixels. */
const rowOf = (letter: number, size: number, ratio: number) => Math.floor(Math.ceil(letter * ratio) * lineHeightOf(letter, size, ratio));

describe('lineHeightOf', () => {
  it.each([1, 1.25, 1.5, 2, 3])('gives every font that fits it the same row, at every size, at a pixel ratio of %d', (ratio) => {
    for (let size = 9; size <= 28; size += 1) {
      for (const perSize of [1.05, 1.16, 1.2]) expect(rowOf(size * perSize, size, ratio)).toBe(Math.round(size * 1.29 * ratio));
    }
  });

  it('stands the usual 14px letters on 18px', () => {
    for (const ratio of [1, 2, 3]) expect(rowOf(14 * 1.16, 14, ratio)).toBe(18 * ratio);
  });

  it('never cuts a letter that is taller than the row', () => {
    expect(lineHeightOf(40, 13, 2)).toBe(1);
  });
});
