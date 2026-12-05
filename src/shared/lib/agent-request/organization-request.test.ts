import { describe, expect, it } from 'vitest';

import { MEASURE_STEP, measureNamesByGoal } from './organization-request';

/** The backticked words a text names, in order: what the agent is asked to write, in either language. */
const namedWords = (text: string) => [...text.matchAll(/`([^`]+)`/g)].map((match) => match[1]);

describe('MEASURE_STEP', () => {
  it('names the same words, keys, values and section in English and Korean, in the same order', () => {
    expect(namedWords(MEASURE_STEP.ko)).toEqual(namedWords(MEASURE_STEP.en));
    for (const word of ['says: measure', 'says: reading', 'says: at_most', 'says: at_least', 'unit', 'when', 'sample', 'judged', 'name', '## Open questions', '14']) {
      expect(namedWords(MEASURE_STEP.en)).toContain(word);
    }
  });

  it('takes a number said with words only when the source gives the number itself', () => {
    expect(MEASURE_STEP.en).toContain('"about 14 days" is the reading `14`, its words kept in the quote; "about two weeks" is no reading');
    expect(MEASURE_STEP.ko).toContain('"14일쯤" 은 값 `14` 이고 그 말은 인용에 남아. "2주쯤" 은 값이 아니야');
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
