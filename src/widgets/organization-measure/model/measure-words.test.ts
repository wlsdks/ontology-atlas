import { createTranslator } from 'use-intl';
import { describe, expect, it } from 'vitest';

import en from '../../../../messages/en.json';
import ko from '../../../../messages/ko.json';
import type { MeasureCaution, MeasureVerdictKind, OrganizationMeasure } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { amountText, cautionLine, cautionLines, MEASURE_SIGNIFICANT_DIGITS, verdictSentence, verdictWordKey, type MeasuresTranslate } from './measure-words';

const english = createTranslator({ locale: 'en', messages: en, namespace: 'organization.measures' }) as unknown as MeasuresTranslate;
const korean = createTranslator({ locale: 'ko', messages: ko, namespace: 'organization.measures' }) as unknown as MeasuresTranslate;
const format = { number: (value: number) => String(value), date: (stamp: string) => stamp };

const reading = (value: number, when: string) => ({
  value, when, basis: 'seen' as const, by: null, byTitle: null, sample: null, source: 'sources/a.md', quote: 'q', baseline: false,
});

const measure = (kind: string, cautions: MeasureCaution[] = []): OrganizationMeasure => ({
  name: 'days to decide a claim',
  counted: 'calendar days',
  unit: 'days',
  target: null,
  readings: [reading(14, '2026-11-10'), reading(11.2, '2026-12-19')],
  definitionChanges: [],
  verdict: { kind: kind as MeasureVerdictKind, reading: 1 },
  cautions,
});

describe("a measure's word on its row", () => {
  const target = (judged: string | null) => ({ bound: 'at_most' as const, value: 10, judged }) as OrganizationMeasure['target'];
  const open = (judged: string | null, gap?: number) => verdictWordKey({ target: target(judged), verdict: { kind: 'not-yet', reading: 1, ...(gap === undefined ? {} : { gap }) } });

  it('speaks of a day to wait for only where the target names one', () => {
    expect(open('2027-01-31', 1.2)).toBe('notYet');
    expect(open(null, 1.2)).toBe('notYetOutside');
    expect(open(null)).toBe('notYetInside');
    expect(verdictWordKey(measure('met'))).toBe('met');
  });
});

const CAUTIONS: MeasureCaution[] = [
  { kind: 'not-defined' },
  { kind: 'definitions-differ' },
  { kind: 'targets-differ' },
  { kind: 'one-reading' },
  { kind: 'definition-changed', date: '2026-12-01' },
  { kind: 'baseline-said', role: 'Claims team lead', latestBasis: 'seen' },
  { kind: 'baseline-said', role: null, latestBasis: 'written' },
  { kind: 'readings-differ', date: '2026-11-12' },
  { kind: 'small-sample', sample: 8 },
  { kind: 'no-balance', goal: 'Hold total payouts' },
];

describe('the sentences a measure reads as', () => {
  it('says each verdict kind in its own sentence, naming the reading it speaks of', () => {
    const kinds: MeasureVerdictKind[] = ['no-readings', 'no-target', 'not-yet', 'not-read-since', 'met', 'not-met', 'cannot-say'];
    const sentences = kinds.map((kind) => verdictSentence(english, format, measure(kind, [{ kind: 'one-reading' }])));
    expect(new Set(sentences).size).toBe(kinds.length);
    expect(sentences).not.toContain(english('verdict.unknown'));
    expect(verdictSentence(english, format, measure('not-met'))).toBe('Not met: 11.2 days on 2026-12-19.');
  });

  it('says how far a value outside the target is from it, and nothing of a distance for one inside', () => {
    const outside = { ...measure('not-yet'), verdict: { kind: 'not-yet' as const, reading: 1, gap: 1.2 } };
    expect(verdictSentence(english, format, outside)).toBe('Outside the target so far. Latest: 11.2 days on 2026-12-19, 1.2 days from the target.');
    expect(verdictSentence(english, format, measure('not-yet'))).toBe('Inside the target so far. Latest: 11.2 days on 2026-12-19.');
    const missed = { ...measure('not-met'), verdict: { kind: 'not-met' as const, reading: 1, gap: 1.2 } };
    expect(verdictSentence(english, format, missed)).toBe('Not met: 11.2 days on 2026-12-19, 1.2 days from the target.');
    expect(verdictSentence(korean, format, outside)).not.toMatch(/[{}]/u);
  });

  it('says the distance of a percentage from its target in percentage points', () => {
    const share = { ...measure('not-met'), unit: '%', verdict: { kind: 'not-met' as const, reading: 1, gap: 8 } };
    expect(verdictSentence(english, format, share)).toBe('Not met: 11.2% on 2026-12-19, 8 points from the target.');
    expect(verdictSentence(korean, format, share)).toContain('8%p');
    // The neighbour: a unit that is not a percentage keeps its own word.
    expect(verdictSentence(english, format, { ...share, unit: 'days' })).toContain('8 days from the target');
  });

  it('says first that a target has no day to be judged on, and only while it is not judged', () => {
    const target = { bound: 'at_most' as const, value: 10, judged: null, basis: 'written' as const, by: null, byTitle: null, when: '2026-10-01', source: 'sources/a.md', quote: 'q' };
    const never = { ...measure('not-yet', [{ kind: 'small-sample', sample: 8 }]), target };
    expect(cautionLines(english, format, never)).toEqual(['No day is set for judging it.', 'The latest value rests on 8 cases.']);
    expect(cautionLines(english, format, { ...never, target: { ...target, judged: '2027-01-31' } })).toEqual(['The latest value rests on 8 cases.']);
    expect(cautionLines(english, format, { ...never, verdict: { kind: 'no-target' as const, reading: 1 } })).toEqual(['The latest value rests on 8 cases.']);
  });

  it('reads a cannot-say as its first caution, and lists only the cautions after it', () => {
    const cannotSay = measure('cannot-say', [{ kind: 'definition-changed', date: '2026-12-01' }, { kind: 'small-sample', sample: 8 }]);
    expect(verdictSentence(english, format, cannotSay)).toBe(`Cannot say: ${english('caution.definitionChanged', { date: '2026-12-01' })}`);
    expect(cautionLines(english, format, cannotSay)).toEqual(['The latest value rests on 8 cases.']);
    expect(cautionLines(english, format, measure('met', [{ kind: 'small-sample', sample: 8 }]))).toHaveLength(1);
  });

  it('does not tell a measure recorded only by hand that what it counts is missing, unless the verdict rests on it', () => {
    const cautions: MeasureCaution[] = [{ kind: 'not-defined' }, { kind: 'one-reading' }];
    const byHand = (kind: string) => ({ ...measure(kind, cautions), readings: [{ ...reading(9, '2026-12-05'), source: 'sources/notes/2026-12-05-1.md' }], verdict: { kind: kind as MeasureVerdictKind, reading: 0 } });
    expect(cautionLines(english, format, byHand('no-target'))).toEqual([english('caution.oneReading')]);
    expect(cautionLines(english, format, measure('no-target', cautions))).toHaveLength(2);
    expect(verdictSentence(english, format, byHand('cannot-say'))).toContain(english('caution.notDefined'));
  });

  it('gives each caution kind its own line, and an unknown verdict or caution kind a general one instead of failing', () => {
    const lines = CAUTIONS.map((caution) => cautionLine(english, format, caution));
    expect(new Set(lines).size).toBe(CAUTIONS.length);
    expect(lines).not.toContain(english('caution.unknown'));
    expect(lines.join(' ')).not.toMatch(/[{}]/u);
    expect(cautionLine(english, format, { kind: 'trend-already-under-way' })).toBe(english('caution.unknown'));
    expect(verdictSentence(english, format, measure('proven'))).toBe(english('verdict.unknown'));
  });

  it('names an unnamed speaker plainly in every language', () => {
    const unnamed = cautionLine(korean, format, { kind: 'baseline-said', role: null, latestBasis: 'seen' });
    expect(unnamed).toContain(korean('caution.someone'));
    expect(unnamed).not.toMatch(/[{}]|null/u);
  });

  it('writes a percentage against its number, a Latin unit a space apart, and any other unit as the language joins it', () => {
    expect(amountText(english, format, 6.3, '%')).toBe('6.3%');
    expect(amountText(english, format, 11.2, 'days')).toBe('11.2 days');
    expect(amountText(korean, format, 11.2, 'days')).toBe('11.2 days');
    expect(amountText(korean, format, 11, '일')).toBe('11일');
    expect(amountText(english, format, 3, null)).toBe('3');
  });

  it('writes a value with every digit it was written with, so one just past its target never reads as the target', () => {
    const written = { number: (value: number) => new Intl.NumberFormat('en', { maximumSignificantDigits: MEASURE_SIGNIFICANT_DIGITS }).format(value), date: (stamp: string) => stamp };
    const justOver = { ...measure('not-met'), readings: [reading(14, '2026-11-10'), reading(10.004, '2026-12-19')] };
    expect(verdictSentence(english, written, justOver)).toBe('Not met: 10.004 days on 2026-12-19.');
    expect(written.number(0.000123456789012345)).toBe('0.000123456789012345');
    expect(written.number(-1234567890.12345)).toBe('-1,234,567,890.12345');
    expect(written.number(14)).toBe('14');
  });
});
