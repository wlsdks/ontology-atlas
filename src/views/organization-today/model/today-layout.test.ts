import { describe, expect, it } from 'vitest';

import type { OrganizationRisk } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { dayLine, daysFrom, newRows, nextDays, nextRowIndex, partiesOf, riskMarkStep, riskWhy } from './today-layout';

const risk = (parts: Partial<OrganizationRisk>): OrganizationRisk => ({
  kind: 'differingOnPath', about: [{ slug: 'organization/decisions/limit', title: 'Limit' }], reasons: [], ask: [], mine: false, linkedFrom: 0, daysLate: null, daysUntil: null, ...parts,
});
const reason = (step: OrganizationRisk['reasons'][number]['step'], answer: string | null = 'A') => ({ slug: 'organization/decisions/limit', says: 'decided_by', answer, to: null, step });

describe('a risk row', () => {
  it('carries accounts that differ when any reason differs, else the weakest step, else no mark', () => {
    expect(riskMarkStep(risk({ reasons: [reason('firm'), reason('differ')] }))).toBe('differ');
    expect(riskMarkStep(risk({ reasons: [reason('firm'), reason('thin'), reason('stated')] }))).toBe('thin');
    expect(riskMarkStep(risk({ reasons: [reason(null, null)] }))).toBeNull();
  });

  it('says why from its own values: late or soon first, then the differing answers, an unknown place or the first answer', () => {
    expect(riskWhy(risk({ kind: 'blocked', daysLate: 3 }))).toEqual({ kind: 'late', days: 3 });
    expect(riskWhy(risk({ kind: 'blocked', daysUntil: 0 }))).toEqual({ kind: 'soon', days: 0 });
    expect(riskWhy(risk({ reasons: [reason('differ', 'Claims lead'), reason('differ', 'Finance lead')] }))).toEqual({ kind: 'differ', answers: ['Claims lead', 'Finance lead'] });
    expect(riskWhy(risk({ reasons: [reason(null, null)] }))).toEqual({ kind: 'unknown', says: 'decided_by' });
    expect(riskWhy(risk({ kind: 'oneSeat', reasons: [reason('thin'), reason('stated'), reason('stated')] }))).toEqual({ kind: 'rests', count: 3 });
    expect(riskWhy(risk({ kind: 'opposed', reasons: [reason('stated', 'Finance lead')] }))).toEqual({ kind: 'answer', says: 'decided_by', answer: 'Finance lead' });
    expect(riskWhy(risk({}))).toBeNull();
  });
});

describe('a promise’s parties', () => {
  it('name the person’s own seat as themselves and every other seat by its title', () => {
    const seat = { slug: 'organization/roles/engineer', title: 'Engineer' };
    expect(partiesOf([seat, { slug: 'organization/roles/lead', title: 'Lead' }], seat).map((party) => party.me)).toEqual([true, false]);
    expect(partiesOf([seat], null).map((party) => party.me)).toEqual([false]);
  });
});

describe('new answers', () => {
  it('show a document’s title on the first row of its group only', () => {
    const answer = (slug: string) => ({ document: { slug, title: slug }, says: 'due', answer: 'x', to: null, step: 'firm' as const, arrived: '2026-12-09' });
    expect(newRows([answer('a'), answer('a'), answer('b'), answer('a')]).map((row) => row.opensGroup)).toEqual([true, false, true, true]);
  });
});

describe('the arrow keys', () => {
  it('walk a section’s rows and stop at its ends', () => {
    expect(nextRowIndex(0, 'ArrowDown', 3)).toBe(1);
    expect(nextRowIndex(2, 'ArrowDown', 3)).toBe(2);
    expect(nextRowIndex(0, 'ArrowUp', 3)).toBe(0);
    expect(nextRowIndex(1, 'End', 3)).toBe(2);
    expect(nextRowIndex(2, 'Home', 3)).toBe(0);
    expect(nextRowIndex(1, 'Enter', 3)).toBeNull();
    expect(nextRowIndex(0, 'ArrowDown', 0)).toBeNull();
  });
});

describe('the line of days', () => {
  it('spans today and every due day, places each mark by its day and today by its own', () => {
    const line = dayLine('2026-12-10', ['2026-12-07', '2026-12-11', '2026-12-13', null]);
    expect([line.from, line.to]).toEqual(['2026-12-07', '2026-12-13']);
    expect(line.today).toBeCloseTo(0.5);
    expect(line.marks).toEqual([0, 4 / 6, 1, null]);
  });

  it('is at least six days long when every promise falls on one day', () => {
    const line = dayLine('2026-12-10', ['2026-12-10']);
    expect(daysFrom(line.from, line.to)).toBe(6);
    expect(line.today).toBe(0);
  });

  it('keeps today’s label and drops a label that would print over one already kept', () => {
    const line = dayLine('2026-12-10', ['2026-12-11', '2026-11-01'], { minGap: 0.1 });
    const days = line.labels.map((label) => label.day);
    expect(days).toContain('2026-12-10');
    expect(days).not.toContain('2026-12-11');
    expect(line.labels.find((label) => label.today)?.day).toBe('2026-12-10');
    expect(line.labels.map((label) => label.at)).toEqual([...line.labels.map((label) => label.at)].sort((a, b) => a - b));
  });
});

describe('the next days of a day with nothing', () => {
  it('are today and the five after it, each holding the promises due then', () => {
    const days = nextDays('2026-12-30', [{ due: '2027-01-02' }, { due: '2026-12-30' }], 5);
    expect(days.map((entry) => entry.day)).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04']);
    expect(days.map((entry) => entry.promises.length)).toEqual([1, 0, 0, 1, 0, 0]);
  });
});
