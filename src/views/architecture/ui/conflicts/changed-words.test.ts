import { describe, expect, it } from 'vitest';

import { changedWords } from './changed-words';

const marked = (lines: string[], before: string[]) => changedWords(lines, before).map((line) => line.map(({ text, isChanged }) => (isChanged ? `[${text}]` : text)).join(''));

describe('changedWords', () => {
  it('marks what a side put in, as one run over the signs between its words', () => {
    expect(marked(['export function total(cart: Cart, hold: Hold | null) {'], ['export function total(cart: Cart) {'])).toEqual(['export function total(cart: Cart[, hold: Hold | null]) {']);
  });

  it('keeps every letter, line by line, and never marks an indent alone', () => {
    const lines = ['', '    return total;', 'const a = 1'];
    const cut = changedWords(lines, ['  return total;']);
    expect(cut.map((line) => line.map(({ text }) => text).join(''))).toEqual(lines);
    expect(marked(lines, ['  return total;'])[1]).toBe('    return total;');
  });

  it('tells nothing apart when no text before both is known', () => {
    expect(marked(['a = 1'], [])).toEqual(['a = 1']);
  });
});
