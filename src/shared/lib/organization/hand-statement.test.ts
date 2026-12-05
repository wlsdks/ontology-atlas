import { describe, expect, it } from 'vitest';

import { basisChoices, basisReady, dayReady, sentenceLength, sentenceReady } from './hand-statement';

const TODAY = '2026-12-05';

describe('how a person may say they know something by hand', () => {
  it('is told or saw it, and never written', () => {
    expect(basisChoices(3)).toEqual(['said', 'seen']);
    expect(basisChoices(3)).not.toContain('written');
  });

  it('is only "saw it" when the folder has no role to have been told by', () => {
    expect(basisChoices(0)).toEqual(['seen']);
  });

  it('is answered by "saw it" alone, and by "told" only with the role that told it', () => {
    expect(basisReady('seen', null)).toBe(true);
    expect(basisReady('said', 'organization/roles/lead')).toBe(true);
    expect(basisReady('said', null)).toBe(false);
    expect(basisReady(null, null)).toBe(false);
  });
});

describe('the day a person gives', () => {
  it('is a date up to today', () => {
    expect(dayReady(TODAY, TODAY)).toBe(true);
    expect(dayReady('2026-12-06', TODAY)).toBe(false);
    expect(dayReady('', TODAY)).toBe(false);
  });
});

describe('the one sentence', () => {
  it('counts squashed spaces once and a character outside the basic plane once', () => {
    expect(sentenceLength('  a   b  ')).toBe(3);
    expect(sentenceLength('\u{1F600}ab')).toBe(3);
  });

  it('is four characters besides spaces up to 200, on one line', () => {
    expect(sentenceReady('ab c')).toBe(false);
    expect(sentenceReady('abcd')).toBe(true);
    expect(sentenceReady('x'.repeat(200))).toBe(true);
    expect(sentenceReady('x'.repeat(201))).toBe(false);
    expect(sentenceReady('first line\nsecond line')).toBe(false);
  });
});
