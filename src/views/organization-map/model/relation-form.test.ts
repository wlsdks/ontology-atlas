import { describe, expect, it } from 'vitest';

import { relationDraftMissing, type RelationDraft } from './relation-form';

const TODAY = '2026-12-05';
const told: RelationDraft = { option: 0, basis: 'said', by: 'organization/roles/lead', when: TODAY, sentence: 'Mina approves refunds above the line.' };

describe('the relation form', () => {
  it('can be saved once a told relation names who told it, a date up to today and one sentence', () => {
    expect(relationDraftMissing(told, TODAY)).toBeNull();
    expect(relationDraftMissing({ ...told, by: null }, TODAY)).toBe('by');
    expect(relationDraftMissing({ ...told, when: '2026-12-06' }, TODAY)).toBe('when');
    expect(relationDraftMissing({ ...told, option: null }, TODAY)).toBe('relation');
    expect(relationDraftMissing({ ...told, basis: null }, TODAY)).toBe('basis');
  });

  it('needs no speaker for what was seen, and refuses a sentence too short, too long or on two lines', () => {
    expect(relationDraftMissing({ ...told, basis: 'seen', by: null }, TODAY)).toBeNull();
    expect(relationDraftMissing({ ...told, sentence: '  ab ' }, TODAY)).toBe('sentence');
    expect(relationDraftMissing({ ...told, sentence: 'x'.repeat(201) }, TODAY)).toBe('sentenceLong');
    expect(relationDraftMissing({ ...told, sentence: 'x'.repeat(200) }, TODAY)).toBeNull();
    expect(relationDraftMissing({ ...told, sentence: 'first line\nsecond line' }, TODAY)).toBe('sentence');
  });

  it('needs four characters besides spaces, as the write counts its shortest quote', () => {
    expect(relationDraftMissing({ ...told, sentence: 'ab c' }, TODAY)).toBe('sentence');
    expect(relationDraftMissing({ ...told, sentence: 'abcd' }, TODAY)).toBeNull();
  });

  it('refuses every line break the write refuses', () => {
    for (const breaks of ['\u2028', '\u2029', '\u0085', '\u000B', '\u000C']) {
      expect(relationDraftMissing({ ...told, sentence: `first line${breaks}second line` }, TODAY), JSON.stringify(breaks)).toBe('sentence');
    }
  });
});
