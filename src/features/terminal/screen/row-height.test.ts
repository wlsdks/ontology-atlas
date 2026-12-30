import { describe, expect, it, vi } from 'vitest';

import type { LineSpacing } from '@/shared/lib/preferences/terminal-preferences';

import { lineHeightOf, rowHeightOf, wholeLetterSize } from './row-height';

const rowOf = (letter: number, size: number, ratio: number, spacing: LineSpacing = 'normal') => rowHeightOf(letter, size, ratio, spacing);

describe('lineHeightOf', () => {
  it.each([1, 1.25, 1.5, 2, 3])('gives every font that fits it the same row, at every size, at a pixel ratio of %d', (ratio) => {
    for (let size = 9; size <= 28; size += 1) {
      for (const perSize of [1.05, 1.16, 1.2]) expect(rowOf(size * perSize, size, ratio)).toBe(Math.round(size * 1.43 * ratio));
    }
  });

  it('stands the usual 14px letters on 20px', () => {
    for (const ratio of [1, 2, 3]) expect(rowOf(14 * 1.16, 14, ratio)).toBe(20 * ratio);
  });

  it('stands them closer or further apart', () => {
    for (const ratio of [1, 2, 3]) {
      const rows = (['tight', 'normal', 'wide'] as const).map((spacing) => rowOf(14 * 1.1, 14, ratio, spacing));
      expect(rows).toEqual([1.15, 1.43, 1.64].map((share) => Math.round(14 * share * ratio)));
    }
  });

  it('stands letters as tall as a normal row no closer when tight is asked for', () => {
    expect(lineHeightOf(20, 14, 2, 'tight')).not.toBe(lineHeightOf(20, 14, 2, 'normal'));
    expect(rowOf(20, 14, 2, 'tight')).toBe(rowOf(20, 14, 2));
  });

  it('never cuts a letter that is taller than the row', () => {
    expect(lineHeightOf(40, 13, 2, 'normal')).toBe(1);
  });
});

describe('wholeLetterSize', () => {
  /** What Linux measured of D2Coding at each size asked for. */
  const onLinux: Readonly<Record<number, number>> = { 14: 6.999969482421875, 14.015625: 6.999969482421875, 14.03125: 7.007843017578125 };

  it('asks for the first larger size whose letter measures its whole pixels', () => {
    expect(wholeLetterSize(14, 1, (size) => onLinux[size]!)).toBe(14.03125);
  });

  it('leaves the size as it is when no size near it does better', () => {
    expect(wholeLetterSize(14, 1, () => 6.999969482421875)).toBe(14);
  });

  it('leaves every other letter as it is, and measures it once', () => {
    for (const [size, width, ratio] of [[14, 7, 1], [14, 7, 2], [13, 6.5, 1], [12, 6.0000457763671875, 1], [14, 8.39996337890625, 1], [20, 11.95, 1], [14, 0, 1]] as const) {
      const widthAt = vi.fn(() => width);
      expect(wholeLetterSize(size, ratio, widthAt)).toBe(size);
      expect(widthAt).toHaveBeenCalledTimes(1);
    }
  });
});
