import { describe, expect, it } from 'vitest';

import type { OrganizationMeasure, OrganizationMeasures } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { latestReading, measuresOfGoal } from './goal-measures';

const measure = (name: string, values: number[]): OrganizationMeasure => ({
  name,
  counted: null,
  unit: 'days',
  target: null,
  readings: values.map((value, index) => ({
    value, when: `2026-12-1${index}`, basis: 'seen', by: null, byTitle: null, sample: null, source: 's.md', quote: 'q', baseline: index === 0,
  })),
  definitionChanges: [],
  verdict: { kind: values.length > 0 ? 'no-target' : 'no-readings' },
  cautions: [],
});

const MEASURES: OrganizationMeasures = {
  goals: [{ slug: 'organization/goals/faster', title: 'Faster', measures: [measure('days to decide', [14, 11]), measure('share decided', [])] }],
  goalsWithout: [{ slug: 'organization/goals/payouts', title: 'Payouts' }],
};

describe("a goal's measures in Organization", () => {
  it('are the measures the read lists under that goal, in its order', () => {
    expect(measuresOfGoal(MEASURES, 'organization/goals/faster').map((entry) => entry.name)).toEqual(['days to decide', 'share decided']);
  });

  it('are none for a goal without a measure, for a slug the read does not hold, and before anything is read', () => {
    expect(measuresOfGoal(MEASURES, 'organization/goals/payouts')).toEqual([]);
    expect(measuresOfGoal(MEASURES, 'organization/goals/none')).toEqual([]);
    expect(measuresOfGoal(null, 'organization/goals/faster')).toEqual([]);
  });

  it('name the last reading as the latest value, and none before the first', () => {
    const [days, share] = measuresOfGoal(MEASURES, 'organization/goals/faster');
    expect(latestReading(days!)?.value).toBe(11);
    expect(latestReading(share!)).toBeNull();
  });
});
