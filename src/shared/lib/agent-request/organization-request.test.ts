import { describe, expect, it } from 'vitest';

import { FIND_MEASURE_STEP, measureNamesByGoal, READ_MEASURE_STEP } from './organization-request';

/** The backticked words a text names, in order: what the agent is asked to write, in either language. */
const namedWords = (text: string) => [...text.matchAll(/`([^`]+)`/g)].map((match) => match[1]);

const STEPS = { read: READ_MEASURE_STEP, find: FIND_MEASURE_STEP };

describe('the measure step of the read and the find requests', () => {
  for (const [request, step] of Object.entries(STEPS)) {
    it(`names the same words, keys, values and section in English and Korean, in the same order (${request})`, () => {
      expect(namedWords(step.ko)).toEqual(namedWords(step.en));
      for (const word of ['says: measure', 'says: reading', 'says: at_most', 'says: at_least', 'unit', 'when', 'sample', 'judged', 'name', '## Open questions', '14']) {
        expect(namedWords(step.en)).toContain(word);
      }
    });

    it(`takes a number said with words only when the source gives the number itself (${request})`, () => {
      expect(step.en).toContain('"about 14 days" is the reading `14`, its words kept in the quote; "about two weeks" is no reading');
      expect(step.ko).toContain('"14일쯤" 은 값 `14` 이고 그 말은 인용에 남아. "2주쯤" 은 값이 아니야');
    });
  }

  it('keeps any other number as a fact when reading, and leaves it out when only measures are written', () => {
    for (const locale of ['en', 'ko'] as const) {
      const shared = READ_MEASURE_STEP[locale].slice(0, READ_MEASURE_STEP[locale].lastIndexOf('. ') + 1);
      expect(FIND_MEASURE_STEP[locale].startsWith(shared)).toBe(true);
      expect(READ_MEASURE_STEP[locale].slice(shared.length)).toBe(locale === 'en' ? ' Any other number stays a fact.' : ' 다른 숫자는 사실로 남겨.');
      expect(FIND_MEASURE_STEP[locale].slice(shared.length)).toBe(locale === 'en' ? ' Leave any other number out.' : ' 다른 숫자는 빼.');
    }
  });
});

describe('measureNamesByGoal', () => {
  it("gives each goal's measure names in the command's order, and nothing for a goal without one or no answer", () => {
    const measure = (name: string) => ({ name }) as never;
    const names = measureNamesByGoal({
      goals: [
        { slug: 'organization/goals/faster', title: 'Faster', measures: [measure('days to decide'), measure('refunds reopened')] },
        { slug: 'organization/goals/cheaper', title: 'Cheaper', measures: [measure('cost per claim')] },
      ],
      goalsWithout: [{ slug: 'organization/goals/kinder', title: 'Kinder' }],
    });
    expect(names.get('organization/goals/faster')).toEqual(['days to decide', 'refunds reopened']);
    expect(names.get('organization/goals/cheaper')).toEqual(['cost per claim']);
    expect(names.get('organization/goals/kinder')).toBeUndefined();
    expect(measureNamesByGoal(null).size).toBe(0);
  });
});
