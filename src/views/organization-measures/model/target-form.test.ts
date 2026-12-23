import { describe, expect, it } from 'vitest';

import en from '../../../../messages/en/organization.json';
import ja from '../../../../messages/ja/organization.json';
import ko from '../../../../messages/ko/organization.json';
import zh from '../../../../messages/zh/organization.json';
import { readTargetRefusal, targetDraftMissing, type TargetDraft } from './target-form';

const seen: TargetDraft = { bound: 'at_most', value: '10', judged: '', basis: 'seen', by: null, sentence: 'The kickoff deck says ten days.' };

describe('the target form', () => {
  it('offers Set target once a number is typed, with how it is known and one sentence; the judged day may stay empty', () => {
    expect(targetDraftMissing(seen)).toBeNull();
    expect(targetDraftMissing({ ...seen, judged: '2027-01-31' })).toBeNull();
    expect(targetDraftMissing({ ...seen, value: ' ' })).toBe('value');
    expect(targetDraftMissing({ ...seen, basis: null })).toBe('basis');
    expect(targetDraftMissing({ ...seen, basis: 'said' })).toBe('by');
    expect(targetDraftMissing({ ...seen, basis: 'said', by: 'organization/roles/lead' })).toBeNull();
    expect(targetDraftMissing({ ...seen, sentence: 'ab' })).toBe('sentence');
  });

  it('leaves whether the number is a plain number to the write, which says so beside the number', () => {
    expect(targetDraftMissing({ ...seen, value: 'about 10' })).toBeNull();
  });
});

const CODES: Array<[string, string, string]> = [
  ['organization-hand-not-a-number: about 10', 'measures.addValue.refusal.notANumber', 'value'],
  ['organization-hand-judged-day: end of January', 'measures.setTarget.refusal.judgedDay', 'judged'],
  ['organization-hand-bound: reading', 'measures.setTarget.refusal.bound', 'bound'],
  ['organization-hand-has-target: days to decide a claim', 'measures.setTarget.refusal.hasTarget', 'general'],
  ['organization-hand-not-a-measure: days to pay', 'measures.setTarget.refusal.notAMeasure', 'general'],
  ['organization-hand-not-a-goal: organization/roles/lead', 'measures.addValue.refusal.notAGoal', 'general'],
  ['organization-hand-written-by-hand', 'measures.addValue.refusal.writtenByHand', 'basis'],
  ['organization-hand-speaker: ', 'map.hand.refusal.speaker', 'by'],
  ['organization-hand-sentence: line-break', 'map.hand.refusal.sentence', 'sentence'],
  ['organization-file-changed: organization/_log.md', 'map.hand.refusal.fileChanged', 'general'],
  ['organization-hand-half-written: organization/goals/faster.md', 'map.hand.refusal.halfWritten', 'general'],
];

const at = (messages: unknown, key: string) => key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], messages);

describe('a target refused', () => {
  it.each(CODES)('reads %s as its own sentence beside its field', (raw, key, field) => {
    expect(readTargetRefusal(raw)).toEqual({ key, field, code: null });
  });

  it('reads the judge and any unknown code as the general sentence with the raw code beside it', () => {
    const judged = 'organization-hand-judged: quote-not-in-source organization/goals/faster claim 4';
    expect(readTargetRefusal(judged)).toEqual({ key: 'map.hand.refusal.general', field: 'general', code: judged });
  });

  it('has every sentence it can show in all four languages', () => {
    for (const messages of [en, ko, ja, zh]) {
      for (const [, key] of CODES) expect(at(messages, key), key).toMatch(/\S/u);
    }
  });
});
