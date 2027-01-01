import { describe, expect, it } from 'vitest';

import type { OrganizationRisk } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { dayLine, daysFrom, newGroups, nextDays, partiesOf, partiesWording, riskApart, riskLabel, riskMarkStep, riskNext, riskSentence, splitQuestions } from './today-layout';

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

  it('names only the answers of the relation its sentence is about', () => {
    const amount = { ...reason('differ', '300,000'), says: 'limit' };
    const about = [{ slug: 'organization/decisions/limit', title: 'Limit' }, { slug: 'organization/work/refunds', title: 'Refunds' }];
    expect(riskSentence(risk({ about, reasons: [reason('differ', 'Lead'), reason('differ', 'Finance'), amount, { ...amount, answer: '500,000' }] }))).toMatchObject({ says: 'decided_by', answers: ['Lead', 'Finance'] });
  });

  it('says why it matters from its own values, one sentence shape per kind', () => {
    const limit = { slug: 'organization/decisions/limit', title: 'Limit' };
    const refunds = { slug: 'organization/work/refunds', title: 'Refunds' };
    const intake = { slug: 'organization/work/intake', title: 'Intake' };
    expect(riskSentence(risk({ kind: 'blocked', daysLate: 3 }))).toEqual({ kind: 'late', subject: 'Limit', days: 3 });
    expect(riskSentence(risk({ kind: 'blocked', daysUntil: 0 }))).toEqual({ kind: 'soon', subject: 'Limit', days: 0 });
    // On the path: what rests on it is the first work and a count of the rest; differing before unknown.
    expect(riskSentence(risk({ about: [limit, refunds, intake], reasons: [reason(null, null), reason('differ', 'Claims lead'), reason('differ', 'Finance lead')] })))
      .toEqual({ kind: 'differ', subject: 'Limit', works: 'Refunds', more: 1, says: 'decided_by', answers: ['Claims lead', 'Finance lead'] });
    expect(riskSentence(risk({ about: [limit, refunds], reasons: [{ ...reason(null, null), says: 'access_granted_by' }] })))
      .toEqual({ kind: 'unknown', subject: 'Limit', works: 'Refunds', more: 0, says: 'access_granted_by' });
    expect(riskSentence(risk({ kind: 'opposed', reasons: [{ ...reason('stated', 'Finance lead'), says: 'opposed_by' }] }))).toEqual({ kind: 'opposedBy', subject: 'Limit', opposers: ['Finance lead'] });
    expect(riskSentence(risk({ kind: 'opposed', about: [limit, intake] }))).toEqual({ kind: 'pulls', subject: 'Limit', other: 'Intake' });
    expect(riskSentence(risk({ kind: 'oneSeat', about: [limit, refunds, intake] }))).toEqual({ kind: 'oneSeat', subject: 'Limit', count: 2 });
    expect(riskSentence(risk({ kind: 'thinLoadBearing', linkedFrom: 4, reasons: [reason('thin', 'Finance lead')] })))
      .toEqual({ kind: 'thin', subject: 'Limit', count: 4, says: 'decided_by', answer: 'Finance lead' });
  });

  it('is told from one with the same title and kind by the first part that differs', () => {
    const goal = { slug: 'organization/goals/faster', title: 'Faster' };
    const pulls = (title: string) => risk({ kind: 'opposed', about: [goal, { slug: title, title }] });
    const unsaid = (says: string) => risk({ about: [goal, { slug: 'organization/work/intake', title: 'Intake' }], reasons: [{ ...reason(null, null), says }] });
    const risks = [pulls('Cheaper'), pulls('Safer'), unsaid('decided_by'), unsaid('access_granted_by'), risk({ kind: 'blocked', about: [goal], daysLate: 2 }), risk({ kind: 'blocked', about: [goal], daysLate: 3 })];
    expect(risks.map((each) => riskApart(each, risks, (says) => says, (names) => names.join()))).toEqual(['Cheaper', 'Safer', 'decided_by', 'access_granted_by', null, null]);
  });

  it('says nothing when a part its sentence needs is missing', () => {
    expect(riskSentence(risk({ reasons: [reason(null, null)] }))).toBeNull();
    expect(riskSentence(risk({ kind: 'oneSeat' }))).toBeNull();
    expect(riskSentence(risk({ kind: 'thinLoadBearing', reasons: [reason('stated')] }))).toBeNull();
    expect(riskSentence(risk({ about: [] }))).toBeNull();
  });

  it('names a blocked promise not yet past due as due soon', () => {
    expect(riskLabel(risk({ kind: 'blocked', daysLate: 2 }))).toBe('blocked');
    expect(riskLabel(risk({ kind: 'blocked', daysUntil: 1 }))).toBe('blockedSoon');
    expect(riskLabel(risk({ kind: 'oneSeat' }))).toBe('oneSeat');
  });

  it('ends with the seats to ask, else with the person themselves, else with nothing', () => {
    const lead = { slug: 'organization/roles/lead', title: 'Lead' };
    expect(riskNext(risk({ ask: [lead], mine: true }))).toEqual({ kind: 'ask', seats: ['Lead'] });
    expect(riskNext(risk({ mine: true }))).toEqual({ kind: 'yours' });
    expect(riskNext(risk({}))).toBeNull();
  });
});

describe('a promise’s parties', () => {
  it('name the person’s own seat as themselves and every other seat by its title', () => {
    const seat = { slug: 'organization/roles/engineer', title: 'Engineer' };
    expect(partiesOf([seat, { slug: 'organization/roles/lead', title: 'Lead' }], seat).map((party) => party.me)).toEqual([true, false]);
    expect(partiesOf([seat], null).map((party) => party.me)).toEqual([false]);
  });

  it('say in words which side no source has named, and draw the arrow only between two named sides', () => {
    expect([partiesWording(1, 2), partiesWording(1, 0), partiesWording(0, 1), partiesWording(0, 0)])
      .toEqual(['parties', 'partiesNoReceiver', 'partiesNoGiver', 'partiesUnknown']);
  });
});

describe('new answers', () => {
  it('stand under their document once, in the order each document first comes', () => {
    const answer = (slug: string, says: string) => ({ document: { slug, title: slug }, says, answer: 'x', to: null, step: 'firm' as const, arrived: '2026-12-09' });
    const groups = newGroups([answer('a', 'due'), answer('a', 'state'), answer('b', 'due'), answer('a', 'about')]);
    expect(groups.map((group) => [group.document.slug, group.answers.map((entry) => entry.says)])).toEqual([['a', ['due', 'state', 'about']], ['b', ['due']]]);
  });
});

describe('the questions', () => {
  it('asked of the person’s own seat stand apart from those to ask others, each keeping its order', () => {
    const question = (text: string, mine: boolean) => ({ document: { slug: 'd', title: 'D' }, text, ask: null, mine, onRisk: false });
    const { toOthers, mine } = splitQuestions([question('one', false), question('two', true), question('three', false), question('four', true)]);
    expect(toOthers.map((entry) => entry.text)).toEqual(['one', 'three']);
    expect(mine.map((entry) => entry.text)).toEqual(['two', 'four']);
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
