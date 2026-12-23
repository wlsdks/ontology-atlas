import { describe, expect, it } from 'vitest';

import { DRAWN_CHARS, DRAWN_LINES, drawnPart, pieceText, textStart } from './drawn-part';

const drawn = (lines: string[], around?: { index: number; at: number }) =>
  drawnPart(lines, around).pieces.map((piece) => pieceText(lines[piece.index]!, piece));

describe('drawnPart', () => {
  it('draws every line of a text that fits, wherever the place to show is', () => {
    const lines = ['one', '', 'three'];
    expect(drawn(lines, { index: 2, at: 1 })).toEqual(lines);
    expect(drawnPart(lines)).toMatchObject({ shown: 8, total: 8 });
  });

  it('stops at the lines a screen may hold, a stretch of them above the place to show', () => {
    const lines = Array.from({ length: 5_000 }, (_, index) => `line ${index}`);
    const around = drawn(lines, { index: 3_000, at: 0 });
    expect(around).toHaveLength(DRAWN_LINES);
    expect(around[0]).toBe('line 2800');
    expect(drawn(lines)[0]).toBe('line 0');
  });

  it('stops at the characters a screen may hold, across lines as within one', () => {
    const lines = Array.from({ length: 10 }, () => 'x'.repeat(30_000));
    const part = drawnPart(lines, { index: 5, at: 10_000 });
    expect(part.pieces[0]).toEqual({ index: 4, from: 15_000, to: 30_000 });
    expect(part).toMatchObject({ shown: DRAWN_CHARS, total: 300_000 });
  });

  it('never cuts a character in half', () => {
    const line = `x${'😀'.repeat(200_000)}`;
    for (const at of [1, 100_001, 400_001]) {
      const [text] = drawn([line], { index: 0, at });
      expect(text!.isWellFormed()).toBe(true);
    }
    expect(textStart('ab😀', 3)).toBe('ab…');
    expect(textStart('ab', 3)).toBe('ab');
  });
});
