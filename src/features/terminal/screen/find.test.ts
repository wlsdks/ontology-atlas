import { describe, expect, it } from 'vitest';

import { findTerm } from './find';

describe('findTerm', () => {
  it('finds a Korean word as typed and as macOS writes it in file names', () => {
    const { term, regex } = findTerm('회의 (1).md');
    expect(regex).toBe(true);
    for (const form of ['NFC', 'NFD'] as const) expect(new RegExp(term).test(`ls: 회의 (1).md`.normalize(form))).toBe(true);
    expect(new RegExp(term).test('회의 1.md')).toBe(false);
  });

  it('looks for other words exactly as typed', () => {
    expect(findTerm('a.b(')).toEqual({ term: 'a.b(', regex: false });
  });
});
