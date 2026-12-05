import { createTranslator } from 'use-intl';
import { describe, expect, it } from 'vitest';

import en from '../../../../messages/en.json';
import { problemReasonKey } from './problem-reason';

const english = createTranslator({ locale: 'en', messages: en, namespace: 'organization' }) as unknown as (key: string, values?: Record<string, string>) => string;
const MEASURE_CODES = [
  'measure-not-on-goal', 'measure-value', 'measure-without-name', 'measure-too-long', 'measure-value-not-a-number',
  'unit-not-on-measure', 'sample-not-on-reading', 'judged-not-on-target', 'bad-sample', 'bad-date:judged',
];

describe('a problem code in words', () => {
  it('says each measure code in a sentence of its own, never the general one', () => {
    const sentences = MEASURE_CODES.map((code) => english(problemReasonKey(code), { key: 'judged' }));
    expect(new Set(sentences).size).toBe(MEASURE_CODES.length);
    expect(sentences).not.toContain(english('problems.other'));
  });

  it('reads a date key other than judged by the general date sentence, and an unknown code as the general one', () => {
    expect(problemReasonKey('bad-date:since')).toBe('problems.badDate');
    expect(problemReasonKey('bad-date:judged')).toBe('problems.badJudged');
    expect(problemReasonKey('not-a-code')).toBe('problems.other');
  });
});
