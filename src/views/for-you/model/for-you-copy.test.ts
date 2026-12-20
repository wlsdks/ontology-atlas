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
    expect([ko.head.stopped, ko.head.waiting, ko.head.waitingToo].filter((text) => !text.endsWith('요'))).toEqual([]);
    expect(en.head.waiting).toBe('{parts} waiting');
  });

  it('counts a kept change by how many times, not by turns, where the figure is a count', () => {
    expect(ko.change.waitTurns).toMatch(/^확인만 하던 횟수가 세션마다 \{before\}번에서/);
    expect(ko.change.wideSubagent).toMatch(/도구를 부른 횟수가 \{before\}번에서/);
  });
});
