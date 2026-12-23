import { describe, expect, it } from 'vitest';

import { holderUnread, unreadFiles } from './unread-files';

const LEAD = 'organization/roles/claims-lead';
const BUDGET = 'organization/systems/budget';
const problems = [
  { where: LEAD, code: 'unreadable', detail: 'bad yaml' },
  { where: 'organization/decisions/refunds claim 2', code: 'target-missing', detail: LEAD },
  { where: 'organization/work/intake claim 1', code: 'target-missing', detail: 'organization/roles/never-written' },
  { where: 'organization/goals/speed claim 1', code: 'target-missing', detail: BUDGET },
  { where: BUDGET, code: 'unknown-type', detail: '' },
  { where: 'organization/work/intake claim 3', code: 'quote-missing', detail: '' },
];

describe('files left out of every answer', () => {
  it('names each file once, never a document of which only a claim is set aside', () => {
    expect(unreadFiles([...problems, problems[0]!])).toEqual([LEAD, BUDGET]);
  });

  it('finds the documents whose holder is one of them, not those that name a document never written', () => {
    expect([...holderUnread(problems)]).toEqual(['organization/decisions/refunds']);
    const untyped = [{ where: LEAD, code: 'unknown-type', detail: '' }, { where: 'organization/work/a claim 1', code: 'target-type', detail: `${LEAD} is a document of no known type` }];
    expect([...holderUnread(untyped)]).toEqual(['organization/work/a']);
  });
});
