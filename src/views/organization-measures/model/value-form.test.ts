import { describe, expect, it } from 'vitest';

import en from '../../../../messages/en/organization.json';
import ja from '../../../../messages/ja/organization.json';
import ko from '../../../../messages/ko/organization.json';
import zh from '../../../../messages/zh/organization.json';
import { readValueRefusal, valueDraftMissing, type ValueDraft } from './value-form';

const TODAY = '2026-12-05';
const seen: ValueDraft = { name: 'days to decide a claim', value: '9', when: TODAY, sample: '', basis: 'seen', by: null, sentence: 'The export said nine days.' };

describe('the value form', () => {
  it('offers Add once a number is typed, with a day up to today, how it is known and one sentence', () => {
    expect(valueDraftMissing(seen, TODAY)).toBeNull();
    expect(valueDraftMissing({ ...seen, value: '  ' }, TODAY)).toBe('value');
    expect(valueDraftMissing({ ...seen, when: '2026-12-06' }, TODAY)).toBe('when');
    expect(valueDraftMissing({ ...seen, basis: 'said' }, TODAY)).toBe('by');
    expect(valueDraftMissing({ ...seen, basis: 'said', by: 'organization/roles/lead' }, TODAY)).toBeNull();
    expect(valueDraftMissing({ ...seen, sentence: 'ab' }, TODAY)).toBe('sentence');
    expect(valueDraftMissing({ ...seen, name: '' }, TODAY)).toBe('name');
  });

  it('leaves whether the number is a plain number to the write, which says so beside the number', () => {
    expect(valueDraftMissing({ ...seen, value: 'about 9' }, TODAY)).toBeNull();
  });
});

const CODES: Array<[string, string, string]> = [
  ['organization-hand-not-a-number: about 9', 'measures.addValue.refusal.notANumber', 'value'],
  ['organization-hand-sample: 0', 'measures.addValue.refusal.sample', 'sample'],
  ['organization-hand-measure-name: 1 characters, 2 to 40', 'measures.addValue.refusal.measureName', 'name'],
  ['organization-hand-not-a-goal: organization/roles/lead', 'measures.addValue.refusal.notAGoal', 'general'],
  ['organization-hand-not-a-document: organization/goals/gone', 'measures.addValue.refusal.notADocument', 'general'],
  ['organization-hand-written-by-hand', 'measures.addValue.refusal.writtenByHand', 'basis'],
  ['organization-hand-claims-layout: not-a-block-list', 'measures.addValue.refusal.claimsLayout', 'general'],
  ['organization-hand-speaker: ', 'map.hand.refusal.speaker', 'by'],
  ['organization-hand-when: 2099-01-01', 'map.hand.refusal.when', 'when'],
  ['organization-hand-sentence: line-break', 'map.hand.refusal.sentence', 'sentence'],
  ['organization-hand-changed-since: organization/goals/faster.md', 'map.hand.refusal.changedSince', 'general'],
  ['organization-hand-half-written: organization/goals/faster.md', 'map.hand.refusal.halfWritten', 'general'],
  ['organization-file-changed: organization/_log.md', 'map.hand.refusal.fileChanged', 'general'],
];

const at = (messages: unknown, key: string) => key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], messages);

describe('a value refused', () => {
  it.each(CODES)('reads %s as its own sentence beside its field', (raw, key, field) => {
    expect(readValueRefusal(raw)).toEqual({ key, field, code: null });
  });

  it('reads the judge and any unknown code as the general sentence with the raw code beside it', () => {
    const judged = 'organization-hand-judged: quote-not-in-source organization/goals/faster claim 4';
    expect(readValueRefusal(judged)).toEqual({ key: 'map.hand.refusal.general', field: 'general', code: judged });
    expect(readValueRefusal('organization-hand-half-written', { undo: true })).toMatchObject({ key: 'map.hand.refusal.halfWritten' });
  });

  it('has every sentence it can show in all four languages', () => {
    const keys = [...CODES.map(([, key]) => key), 'map.hand.refusal.general', 'map.hand.refusal.undoGeneral'];
    for (const messages of [en, ko, ja, zh]) {
      for (const key of keys) expect(at(messages, key), key).toMatch(/\S/u);
    }
  });
});
