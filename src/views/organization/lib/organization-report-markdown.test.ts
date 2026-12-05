import { describe, expect, it } from 'vitest';

import type { OrganizationReport, ReportMeasureLine, ReportSide } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { organizationReportMarkdown, type ReportWords } from './organization-report-markdown';

const WORDS: ReportWords = {
  title: (date) => `Organization findings · ${date}`,
  basis: (basis) => (basis.from && basis.to ? `Based on ${basis.sources} sources and ${basis.claims} claims, ${basis.from} to ${basis.to}` : null),
  sections: {
    measures: 'Where the numbers stand',
    paperAndPractice: 'Where paper and practice differ',
    moreThanOneAnswer: 'Where there is more than one answer',
    heldByNoOne: 'Held by no one',
    goalsPull: 'Goals that pull against each other',
    notKnown: 'Not known yet',
    pastDue: 'Promises past due',
  },
  paper: 'Paper',
  practice: 'Practice',
  answerWithheld: "An answer in the speaker's own words, not repeated here",
  relationLabel: (says) => ({ decided_by: 'Who decides', takes: 'How long it takes', due: 'Due', in: 'In', owned_by: 'Who owns it' })[says] ?? says,
  answerLabel: (_says, answer) => answer,
  retired: (retired) => (retired === 'replaced' ? 'Replaced' : null),
  said: (heard) => `Said ${heard.count} times, latest ${heard.latest}`,
  seen: (heard) => `Seen ${heard.count} times, latest ${heard.latest}`,
  writtenMore: (count) => `${count} more documents`,
  wantedBy: (names) => `Wanted by ${names}`,
  wantedSpokenOnly: (count, alone) => (alone ? `${count} said so` : `${count} more said so`),
  due: (date) => `Due ${date}`,
  daysLate: (count) => `${count} days late`,
  measure: (line) => ({
    name: line.name ?? "A measure named in someone's own words",
    values: line.latest ? `From ${line.baseline.value} on ${line.baseline.when} to ${line.latest.value} on ${line.latest.when}` : `${line.baseline.value} on ${line.baseline.when}`,
    target: line.target ? `Target: ${line.target.value} or less` : null,
    verdict: `Verdict ${line.verdict}.`,
  }),
};

const MEASURE: ReportMeasureLine = {
  goal: { slug: 'organization/goals/faster', title: 'Faster refunds' },
  name: 'days to decide',
  unit: 'days',
  baseline: { value: 14, when: '2026-11-10', basis: 'written' },
  latest: { value: 11.2, when: '2026-12-19', basis: 'written' },
  target: { bound: 'at_most', value: 10, judged: '2027-01-31' },
  verdict: 'not-yet',
  verdictValue: { value: 11.2, when: '2026-12-19', basis: 'written' },
  gap: 1.2,
  reason: null,
  written: [{ when: '2026-11-09', source: 'sources/2026-11-09-kickoff.md', quote: 'Decide within 10 days.', quoteChecked: true }],
  writtenMore: 0,
  said: { count: 1, latest: '2026-11-10' },
  seen: null,
};

const side = (answer: string | null, evidence: Partial<ReportSide> = {}): ReportSide => ({
  answer, to: null, retired: null, written: [], writtenMore: 0, said: null, seen: null, ...evidence,
});

const EMPTY: OrganizationReport = {
  basis: { sources: 0, claims: 0, from: null, to: null },
  measures: [],
  paperAndPractice: [], moreThanOneAnswer: [], heldByNoOne: [], goalsPull: [], notKnown: [], pastDue: [],
  leftOut: { spoken: 0, secondhand: 0, openQuestions: 0, readings: 0, measuresWithoutValue: 0 },
};

const REPORT: OrganizationReport = {
  basis: { sources: 3, claims: 12, from: '2025-06-01', to: '2026-11-20' },
  measures: [],
  paperAndPractice: [{
    slug: 'organization/decisions/threshold', title: 'Refund threshold', type: 'decision', says: 'decided_by',
    paper: [side('Claims lead', {
      retired: 'replaced',
      written: [{ when: '2025-06-01', source: 'sources/2025-06-01-manual.md', quote: 'Approved by the claims lead.', quoteChecked: true }],
      writtenMore: 2,
    })],
    practice: [side('Finance lead', { said: { count: 2, latest: '2026-11-12' } })],
  }, {
    slug: 'organization/work/approval', title: 'Refund approval', type: 'work', says: 'takes',
    paper: [side('2 days', {
      // The file is withheld: a spoken claim cites the same file.
      written: [{ when: '2026-11-09', source: null, quote: 'Approval takes 2 days.', quoteChecked: true }],
    })],
    practice: [side(null, { seen: { count: 1, latest: '2026-11-20' } })],
  }],
  moreThanOneAnswer: [{
    slug: 'organization/commitments/access', title: 'Ledger access', type: 'commitment', says: 'due',
    paper: [],
    practice: [side('2026-11-15', { said: { count: 1, latest: '2026-11-12' } }), side('2026-11-18', { seen: { count: 1, latest: '2026-11-20' } })],
  }],
  heldByNoOne: [{ slug: 'organization/systems/ledger', title: 'Ledger', type: 'system', hold: 'owns' }],
  goalsPull: [{
    goal: { slug: 'organization/goals/faster', title: 'Faster refunds' },
    against: { slug: 'organization/goals/lower', title: 'Lower payouts' },
    wantedBy: [{ slug: 'organization/units/service', title: 'Customer service' }],
    wantedBySpokenOnly: 1,
    againstWantedBy: [],
    againstWantedBySpokenOnly: 2,
  }],
  notKnown: [{ slug: 'organization/roles/ops', title: 'Operations manager', type: 'role', says: 'in' }],
  pastDue: [
    { slug: 'organization/commitments/access', title: 'Ledger access', promisedBy: { slug: 'organization/roles/finance', title: 'Finance lead' }, due: '2026-11-18', daysLate: 7 },
    { slug: 'organization/commitments/codes', title: 'Rejection codes', promisedBy: null, due: '2026-11-13', daysLate: 12 },
  ],
  leftOut: { spoken: 7, secondhand: 1, openQuestions: 2, readings: 1, measuresWithoutValue: 0 },
};

describe('the report as Markdown', () => {
  it('writes every section in the page\'s order, a written claim as a quote block and a spoken or seen one as a count and date', () => {
    expect(organizationReportMarkdown(REPORT, '2026-11-25', WORDS)).toBe(`# Organization findings · 2026-11-25

Based on 3 sources and 12 claims, 2025-06-01 to 2026-11-20

## Where paper and practice differ

### Refund threshold · Who decides

**Paper** · Claims lead · Replaced

> Approved by the claims lead.
>
> 2025-06-01 · 2025-06-01-manual.md

- 2 more documents

**Practice** · Finance lead

- Said 2 times, latest 2026-11-12

### Refund approval · How long it takes

**Paper** · 2 days

> Approval takes 2 days.
>
> 2026-11-09

**Practice** · _An answer in the speaker's own words, not repeated here_

- Seen 1 times, latest 2026-11-20

## Where there is more than one answer

### Ledger access · Due

**2026-11-15**

- Said 1 times, latest 2026-11-12

**2026-11-18**

- Seen 1 times, latest 2026-11-20

## Held by no one

- Ledger · Who owns it

## Goals that pull against each other

### Faster refunds ↔ Lower payouts

- Faster refunds · Wanted by Customer service · 1 more said so
- Lower payouts · 2 said so

## Not known yet

- Operations manager · In

## Promises past due

- Ledger access · Finance lead · Due 2026-11-18 · 7 days late
- Rejection codes · Due 2026-11-13 · 12 days late
`);
  });

  it('writes a measure first, as its goal and name, its values and target, the verdict, then what it rests on; a withheld name in italics', () => {
    const withheld = { ...MEASURE, name: null, written: [], said: null, seen: { count: 2, latest: '2026-12-19' } };
    expect(organizationReportMarkdown({ ...EMPTY, measures: [MEASURE, withheld], notKnown: REPORT.notKnown }, '2026-12-20', WORDS)).toBe(`# Organization findings · 2026-12-20

## Where the numbers stand

### Faster refunds · days to decide

From 14 on 2026-11-10 to 11.2 on 2026-12-19 · Target: 10 or less

Verdict not-yet.

> Decide within 10 days.
>
> 2026-11-09 · 2026-11-09-kickoff.md

- Said 1 times, latest 2026-11-10

### Faster refunds · _A measure named in someone's own words_

From 14 on 2026-11-10 to 11.2 on 2026-12-19 · Target: 10 or less

Verdict not-yet.

- Seen 2 times, latest 2026-12-19

## Not known yet

- Operations manager · In
`);
  });

  it('leaves out an empty section, and the basis line when no claim dates the report', () => {
    const text = organizationReportMarkdown({ ...EMPTY, notKnown: REPORT.notKnown }, '2026-11-25', WORDS);
    expect(text).toBe('# Organization findings · 2026-11-25\n\n## Not known yet\n\n- Operations manager · In\n');
  });

  it('names a goal of a pulling pair only when someone wants it, and writes no empty bullet', () => {
    const pull = { ...REPORT.goalsPull[0], wantedBy: [], wantedBySpokenOnly: 0, againstWantedBySpokenOnly: 0 };
    const text = organizationReportMarkdown({ ...EMPTY, goalsPull: [pull] }, '2026-11-25', WORDS);
    expect(text).toBe('# Organization findings · 2026-11-25\n\n## Goals that pull against each other\n\n### Faster refunds ↔ Lower payouts\n');
  });
});
