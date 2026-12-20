import { describe, expect, it } from 'vitest';

import en from '../../../../messages/en/forYou.json';
import ko from '../../../../messages/ko/forYou.json';
import koNavRail from '../../../../messages/ko/navRail.json';

const strings = (value: unknown): string[] =>
  typeof value === 'string' ? [value] : value && typeof value === 'object' ? Object.values(value).flatMap(strings) : [];

describe('For you copy', () => {
  it('never addresses the person with the translated second-person pronoun, here or in the rail', () => {
    expect([...strings(ko), ...strings(koNavRail)].filter((text) => text.includes('당신'))).toEqual([]);
  });

  it('heads the page with a full sentence in both languages', () => {
    expect(ko.head).toMatch(/요 · .+째$/);
    expect(ko.headCount).toMatch(/요$/);
    expect(en.head).toBe('{count} waiting · the oldest for {age}');
  });
});
