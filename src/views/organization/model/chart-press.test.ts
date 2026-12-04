import { describe, expect, it } from 'vitest';

import type { OrganizationChart } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import golden from '../../../../src-tauri/crates/organization-documents/tests/fixtures/organization-chart.json';
import { chartLight, isLit, nextPress } from './chart-press';
import { chartFloor } from './chart-rooms';

/** The crate's own answer for its committed fixture folder. */
const CHART = golden as OrganizationChart;
const FLOOR = chartFloor(CHART);
const LEAD = 'organization/roles/claims-team-lead';
const FINANCE_LEAD = 'organization/roles/finance-lead';
const ENGINEER = 'organization/roles/engineer';

describe('chartLight', () => {
  it('lights nothing and draws no line at rest', () => {
    expect(chartLight(CHART, FLOOR, null)).toBeNull();
    expect(isLit(null, ENGINEER)).toBe(true);
  });

  it('joins a seat to the other seat said to hold what it holds where accounts differ, in the tension colour', () => {
    const light = chartLight(CHART, FLOOR, { kind: 'seat', slug: LEAD })!;
    expect(light.lines).toEqual([{
      key: `tension:organization/decisions/refund-threshold:decides:${FINANCE_LEAD}`,
      from: { place: LEAD, holding: { slug: 'organization/decisions/refund-threshold', hold: 'decides' } },
      to: { place: FINANCE_LEAD, holding: { slug: 'organization/decisions/refund-threshold', hold: 'decides' } },
      tone: 'tension',
    }]);
    expect(isLit(light, FINANCE_LEAD)).toBe(true);
    expect(isLit(light, ENGINEER)).toBe(false);
    // The unit that held the claims database on paper only is shown dotted.
    expect(light.holders.get('organization/units/operations-office')).toBe('paperOnly');
  });

  it('joins a seat to whom it promised something past due, in the past-due colour', () => {
    const light = chartLight(CHART, FLOOR, { kind: 'seat', slug: FINANCE_LEAD })!;
    expect(light.lines.map((line) => [line.tone, line.to.place])).toEqual([
      ['tension', LEAD],
      ['pastDue', ENGINEER],
    ]);
    // The goal the seat opposes stays bright on the strip.
    expect(isLit(light, 'organization/goals/faster-refunds')).toBe(true);
  });

  it('lights every holder of a holding, the standing ones full, and draws no line', () => {
    const light = chartLight(CHART, FLOOR, { kind: 'holding', slug: 'organization/systems/claims-db' })!;
    expect(Object.fromEntries(light.holders)).toEqual({
      [LEAD]: 'standing',
      'organization/units/operations-office': 'paperOnly',
    });
    expect(light.lines).toEqual([]);
  });

  it('marks who wants a goal, who opposes it, and who is only heard to, apart', () => {
    const light = chartLight(CHART, FLOOR, { kind: 'goal', slug: 'organization/goals/faster-refunds' })!;
    expect(Object.fromEntries(light.stances)).toEqual({
      'organization/units/claims-team': { stance: 'wants', secondhand: false },
      'organization/units/finance': { stance: 'opposes', secondhand: true },
      [FINANCE_LEAD]: { stance: 'opposes', secondhand: false },
    });
    expect(light.lines).toEqual([]);
  });

  it('marks who wants a goal that pulls against the pressed one', () => {
    const chart: OrganizationChart = {
      ...CHART,
      goals: [
        { slug: 'g/faster', title: 'Faster', wantedBy: [{ who: { slug: 'u/claims', title: 'Claims' }, secondhandOnly: false }], opposedBy: [], pullsAgainst: [{ slug: 'g/cheaper', title: 'Cheaper' }], differs: false, tension: true },
        { slug: 'g/cheaper', title: 'Cheaper', wantedBy: [{ who: { slug: 'u/finance', title: 'Finance' }, secondhandOnly: false }], opposedBy: [], pullsAgainst: [], differs: false, tension: true },
      ],
    };
    const light = chartLight(chart, FLOOR, { kind: 'goal', slug: 'g/cheaper' })!;
    expect(Object.fromEntries(light.stances)).toEqual({
      'u/finance': { stance: 'wants', secondhand: false },
      'u/claims': { stance: 'wantsPulling', secondhand: false },
    });
    expect(isLit(light, 'g/faster')).toBe(true);
  });

  it('lights a room, the rooms inside it and their seats', () => {
    const light = chartLight(CHART, FLOOR, { kind: 'room', slug: 'organization/units/claims-team' })!;
    expect([...light.lit].sort()).toEqual(['organization/units/claims-team', ENGINEER, LEAD].sort());
  });
});

describe('nextPress', () => {
  it('returns to rest when the same thing is pressed again, and moves to anything else', () => {
    const seat = { kind: 'seat', slug: LEAD } as const;
    expect(nextPress(seat, { kind: 'seat', slug: LEAD })).toBeNull();
    expect(nextPress(seat, { kind: 'goal', slug: LEAD })).toEqual({ kind: 'goal', slug: LEAD });
    expect(nextPress(null, seat)).toEqual(seat);
  });
});
