import { createTranslator } from 'use-intl';
import { describe, expect, it } from 'vitest';

import en from '../../../../messages/en.json';
import ko from '../../../../messages/ko.json';
import type { ReportMeasureLine } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import type { MeasuresTranslate } from '@/widgets/organization-measure';

import { reportMeasureWords, type ReportTranslate } from './report-measure-words';

const words = (messages: typeof en, locale: string) => ({
  t: createTranslator({ locale, messages, namespace: 'organization' }) as unknown as ReportTranslate,
  tMeasures: createTranslator({ locale, messages, namespace: 'organization.measures' }) as unknown as MeasuresTranslate,
});
const format = { number: (value: number) => String(value), date: (stamp: string) => stamp };
const english = words(en, 'en');

const LINE: ReportMeasureLine = {
  goal: { slug: 'organization/goals/faster', title: 'Faster refund decisions' },
  name: 'days to decide a claim',
  unit: 'days',
  baseline: { value: 14, when: '2026-11-10', basis: 'written' },
  latest: { value: 11.2, when: '2026-12-19', basis: 'written' },
  target: { bound: 'at_most', value: 10, judged: '2027-01-31' },
  verdict: 'not-yet',
  verdictValue: { value: 11.2, when: '2026-12-19', basis: 'written' },
  gap: 1.2,
  reason: null,
  written: [], writtenMore: 0, said: null, seen: null,
};

const say = (line: Partial<ReportMeasureLine>) => reportMeasureWords({ ...LINE, ...line }, english.t, english.tMeasures, format);

describe("a measure's line in the report", () => {
  it('runs from the baseline to the latest value with their days, and a single value stands alone', () => {
    expect(say({}).values).toBe('It went from 14 days on 2026-11-10 to 11.2 days on 2026-12-19');
    expect(say({ latest: null }).values).toBe('14 days on 2026-11-10');
  });

  it('says two equal values as no change', () => {
    expect(say({ latest: { value: 14, when: '2026-12-19', basis: 'written' } }).values).toBe('It was 14 days on both 2026-11-10 and 2026-12-19');
  });

  it('says a said baseline and a written latest value each with its basis, never as a change between them', () => {
    const accounts = { baseline: { value: 42, when: '2026-11-24', basis: 'said' as const }, latest: { value: 38, when: '2026-12-02', basis: 'written' as const }, unit: null };
    expect(say(accounts).values).toBe('Said: 42 (2026-11-24). On paper: 38 (2026-12-02).');
    const korean = words(ko as typeof en, 'ko');
    expect(reportMeasureWords({ ...LINE, ...accounts }, korean.t, korean.tMeasures, format).values).toBe('말로는 42(2026-11-24), 문서로는 38(2026-12-02)');
    // The neighbour: two written values are one account over time.
    expect(say({ ...accounts, baseline: { ...accounts.baseline, basis: 'written' } }).values).toBe('It went from 42 on 2026-11-24 to 38 on 2026-12-02');
  });

  it("names the target in Measures' words, with its judged day only when it has one", () => {
    expect(say({}).target).toBe('Target: 10 days or less, judged 2027-01-31');
    expect(say({ target: { bound: 'at_least', value: 60, judged: null } }).target).toBe('Target: 60 days or more');
    expect(say({ target: null, verdict: 'no-target' }).target).toBeNull();
  });

  it('says how far a value outside the target is, and that one inside is inside', () => {
    expect(say({}).verdict).toBe('Not judged yet; the latest value is 1.2 days from the target.');
    expect(say({ gap: null }).verdict).toBe('Not judged yet; the latest value is inside the target.');
    expect(say({ target: { bound: 'at_most', value: 10, judged: null } }).verdict)
      .toBe('Not judged yet; the latest value is 1.2 days from the target. No day is set for judging it.');
    expect(say({ verdict: 'not-met', gap: 10, verdictValue: { value: 35, when: '2026-12-12', basis: 'written' } }).verdict)
      .toBe('Not met: 35 days on 2026-12-12, 10 days from the target.');
    expect(say({ verdict: 'met', gap: null, verdictValue: { value: 80, when: '2026-12-08', basis: 'written' } }).verdict).toBe('Met: 80 days on 2026-12-08.');
  });

  it('writes cannot say with its reason, a baseline someone said without naming them, and never "because"', () => {
    expect(say({ verdict: 'cannot-say', gap: null, reason: { kind: 'definitions-differ' } }).verdict)
      .toBe('Cannot say yet: Two sources define it differently.');
    const baseline = say({ verdict: 'cannot-say', gap: null, reason: { kind: 'baseline-said', role: null, latestBasis: 'seen' } }).verdict;
    expect(baseline).toBe('Cannot say yet: The baseline is what someone said; the latest value was seen.');
    for (const verdict of ['met', 'not-met', 'not-yet', 'not-read-since', 'cannot-say', 'no-target'] as const) {
      expect(say({ verdict, reason: { kind: 'one-reading' } }).verdict.toLowerCase()).not.toContain('because');
    }
  });

  it("withholds a name in the speaker's own words, and says each part in Korean from the Korean messages", () => {
    expect(say({ name: null }).name).toBe("A measure named in someone's own words");
    const korean = words(ko as typeof en, 'ko');
    const said = reportMeasureWords({ ...LINE, verdict: 'no-target', target: null, gap: null }, korean.t, korean.tMeasures, format);
    expect(said.verdict).toBe(ko.organization.report.measure.verdict.noTarget);
    const target = ko.organization.measures.targetAtMost.replace('{amount}', '10 days');
    expect(reportMeasureWords(LINE, korean.t, korean.tMeasures, format).target)
      .toBe(ko.organization.report.measure.targetJudged.replace('{target}', target).replace('{date}', '2027-01-31'));
  });
});
