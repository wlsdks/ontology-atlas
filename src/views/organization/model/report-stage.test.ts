import { describe, expect, it } from 'vitest';

import type { OrganizationReport } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { reportStage } from './report-stage';

const NOTHING: OrganizationReport = {
  basis: { sources: 2, claims: 4, from: '2026-11-01', to: '2026-11-20' },
  measures: [],
  paperAndPractice: [], moreThanOneAnswer: [], heldByNoOne: [], goalsPull: [], notKnown: [], pastDue: [],
  leftOut: { spoken: 3, secondhand: 0, openQuestions: 1, readings: 0, measuresWithoutValue: 0 },
};

describe('what the report view shows', () => {
  it('reads until an answer, and fails only when the read failed', () => {
    expect(reportStage(null, false)).toBe('reading');
    expect(reportStage(null, true)).toBe('failed');
  });

  it('shows the nothing-found stage when every section is empty, whatever it left out', () => {
    expect(reportStage(NOTHING, false)).toBe('nothing');
  });

  it('shows the report when any one section holds a line', () => {
    const late = { slug: 'organization/commitments/a', title: 'A', promisedBy: null, due: '2026-11-01', daysLate: 3 };
    expect(reportStage({ ...NOTHING, pastDue: [late] }, false)).toBe('report');
    expect(reportStage({ ...NOTHING, heldByNoOne: [{ slug: 'organization/systems/a', title: 'A', type: 'system', hold: 'owns' }] }, false)).toBe('report');
  });
});
