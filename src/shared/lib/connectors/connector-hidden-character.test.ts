import { describe, expect, it } from 'vitest';

import { markHidden } from './connector-hidden-character';

const codeOf = (character: string) => `U+${character.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`;

describe('markHidden', () => {
  it('marks every blank but the space bar\'s own', () => {
    const blanks = Array.from({ length: 0x10000 }, (_, code) => String.fromCharCode(code)).filter((character) => /\s/.test(character) && character !== ' ');
    expect(blanks).toHaveLength(24);
    for (const blank of blanks) expect(markHidden(`a${blank}b`).replace('\n', '')).toBe(`a⟦${codeOf(blank)}⟧b`);
    expect(markHidden('a  b')).toBe('a  b');
  });

  it('marks the stand-in for an object that is not there', () => {
    expect(markHidden('a\ufffcb')).toBe('a⟦U+FFFC⟧b');
  });

  it('leaves letters of every language as they are', () => {
    expect(markHidden('노션 メモ 笔记 é')).toBe('노션 メモ 笔记 é');
  });
});
