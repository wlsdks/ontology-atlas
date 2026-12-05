import { describe, expect, it } from 'vitest';

import { basisChoices, relationDraftReady, sentenceLength, type RelationDraft } from './relation-form';

const TODAY = '2026-12-05';
const told: RelationDraft = { option: 0, basis: 'said', by: 'organization/roles/lead', when: TODAY, sentence: 'Mina approves refunds above the line.' };

describe('how a person may say they know a relation', () => {
  it('is told or saw it, and never written', () => {
    expect(basisChoices(3)).toEqual(['said', 'seen']);
    expect(basisChoices(3)).not.toContain('written');
  });

  it('is only "saw it" when the folder has no role to have been told by', () => {
    expect(basisChoices(0)).toEqual(['seen']);
  });
});

describe('the relation form', () => {
  it('can be saved once a told relation names who told it, a date up to today and one sentence', () => {
    expect(relationDraftReady(told, TODAY)).toBe(true);
    expect(relationDraftReady({ ...told, by: null }, TODAY)).toBe(false);
    expect(relationDraftReady({ ...told, when: '2026-12-06' }, TODAY)).toBe(false);
    expect(relationDraftReady({ ...told, option: null }, TODAY)).toBe(false);
    expect(relationDraftReady({ ...told, basis: null }, TODAY)).toBe(false);
  });

  it('needs no speaker for what was seen, and refuses a sentence too short, too long or on two lines', () => {
    expect(relationDraftReady({ ...told, basis: 'seen', by: null }, TODAY)).toBe(true);
    expect(relationDraftReady({ ...told, sentence: '  ab ' }, TODAY)).toBe(false);
    expect(relationDraftReady({ ...told, sentence: 'x'.repeat(201) }, TODAY)).toBe(false);
    expect(relationDraftReady({ ...told, sentence: 'x'.repeat(200) }, TODAY)).toBe(true);
    expect(relationDraftReady({ ...told, sentence: 'first line\nsecond line' }, TODAY)).toBe(false);
  });

  it('needs four characters besides spaces, as the write counts its shortest quote', () => {
    expect(relationDraftReady({ ...told, sentence: 'ab c' }, TODAY)).toBe(false);
    expect(relationDraftReady({ ...told, sentence: 'abcd' }, TODAY)).toBe(true);
  });

  it('refuses every line break the write refuses', () => {
    for (const breaks of ['\u2028', '\u2029', '\u0085', '\u000B', '\u000C']) {
      expect(relationDraftReady({ ...told, sentence: `first line${breaks}second line` }, TODAY), JSON.stringify(breaks)).toBe(false);
    }
  });

  it('counts squashed spaces once and a character outside the basic plane once', () => {
    expect(sentenceLength('  a   b  ')).toBe(3);
    expect(sentenceLength('\u{1F600}ab')).toBe(3);
  });
});
