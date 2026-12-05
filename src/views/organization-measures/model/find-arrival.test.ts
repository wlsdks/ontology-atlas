import { describe, expect, it } from 'vitest';

import type { MeasureReading, OrganizationMeasure, OrganizationMeasures, OrganizationOverview } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { findArrival, findArrivalSentence, findMeasuresPlace, goalQuestions } from './find-arrival';

const reading = (value: number, when: string): MeasureReading => ({ value, when, basis: 'seen', by: null, byTitle: null, sample: null, source: 'sources/a.md', quote: `mean ${value}`, baseline: false });

const measure = (name: string, readings: MeasureReading[]): OrganizationMeasure => ({
  name, counted: null, unit: 'days', target: null, readings, definitionChanges: [], verdict: { kind: 'no-target' }, cautions: [],
});

const answer = (goals: OrganizationMeasures['goals'], goalsWithout: OrganizationMeasures['goalsWithout'] = []): OrganizationMeasures => ({ goals, goalsWithout });

const NOTHING = answer([], [{ slug: 'organization/goals/faster', title: 'Faster' }, { slug: 'organization/goals/cheaper', title: 'Cheaper' }]);

describe('findArrival', () => {
  it('counts the measures and values a turn added, and the goals they are on', () => {
    const after = answer([
      { slug: 'organization/goals/faster', title: 'Faster', measures: [measure('days to decide', [reading(14, '2026-11-10'), reading(11.2, '2026-12-19')]), measure('reopened', [])] },
      { slug: 'organization/goals/cheaper', title: 'Cheaper', measures: [measure('cost per claim', [reading(40, '2026-12-01')])] },
    ]);
    expect(findArrival(NOTHING, after, 0, 0)).toEqual({ measures: 3, values: 3, goals: 2, questions: 0 });
    expect(findArrivalSentence(findArrival(NOTHING, after, 0, 0))).toBe('measures');
  });

  it('counts only the values added to a measure that was there, one copy of a value already held at a time', () => {
    const before = answer([{ slug: 'organization/goals/faster', title: 'Faster', measures: [measure('days to decide', [reading(14, '2026-11-10')])] }]);
    const after = answer([{ slug: 'organization/goals/faster', title: 'Faster', measures: [measure('days to decide', [reading(14, '2026-11-10'), reading(14, '2026-11-10'), reading(12, '2026-12-01')])] }]);
    const arrival = findArrival(before, after, 1, 1);
    expect(arrival).toEqual({ measures: 0, values: 2, goals: 1, questions: 0 });
    expect(findArrivalSentence(arrival)).toBe('values');
  });

  it('says nothing arrived when the answer is the same, and counts the questions the goals gained', () => {
    const arrival = findArrival(NOTHING, NOTHING, 2, 5);
    expect(arrival).toEqual({ measures: 0, values: 0, goals: 0, questions: 3 });
    expect(findArrivalSentence(arrival)).toBe('nothing');
    expect(findArrival(NOTHING, NOTHING, 5, 2).questions).toBe(0);
  });
});

describe('goalQuestions', () => {
  it('counts the open questions on goal documents and no other', () => {
    const overview = { documents: [
      { type: 'goal', openQuestions: [{ text: 'What is counted?', ask: null }, { text: 'Since when?', ask: null }] },
      { type: 'role', openQuestions: [{ text: 'Who holds it?', ask: null }] },
      { type: 'goal', openQuestions: [] },
    ] } as unknown as OrganizationOverview;
    expect(goalQuestions(overview)).toBe(2);
  });
});

describe('findMeasuresPlace', () => {
  it('offers the action on the stage only with goals and no measure, and in the header only beside a list', () => {
    expect(findMeasuresPlace('no-measure')).toBe('stage');
    expect(findMeasuresPlace('rows')).toBe('header');
    for (const state of ['no-goal', 'reading', 'loading', 'failed', 'no-folder']) expect(findMeasuresPlace(state)).toBeNull();
  });
});
