import { describe, expect, it } from 'vitest';

import type { AnswerCertainty, OverviewAnswer } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { certaintyIndex, markOf } from './answer-certainty';

const certainty = (parts: Partial<AnswerCertainty>): AnswerCertainty => ({
  slug: 'organization/decisions/refund-limit', says: 'decided_by', answer: 'Claims lead', to: 'organization/roles/claims-lead',
  step: 'stated', voices: [], newest: '2026-12-03', daysOld: 7, fresh: true, differing: [], ...parts,
});
const answer = (parts: Partial<OverviewAnswer>): OverviewAnswer => ({
  answer: 'Claims lead', to: 'organization/roles/claims-lead', standing: true, retired: null, claims: [], claimIds: [], ...parts,
});

describe('the step mark beside an answer in Organization', () => {
  const index = certaintyIndex({
    today: '2026-12-10',
    windowDays: 30,
    answers: [
      certainty({ step: 'thin', voices: [{ basis: 'said', by: 'organization/roles/finance-lead', source: null, newest: '2026-12-03', ownGround: false }] }),
      certainty({ says: 'fact:team size', answer: 'twelve', to: null, step: 'firm', fresh: false, newest: '2026-10-01' }),
      certainty({
        says: 'owned_by', answer: 'Finance lead', to: 'organization/roles/finance-lead', step: 'differ',
        differing: [{ answer: 'Finance lead', to: 'organization/roles/finance-lead', voices: [] }, { answer: 'Claims lead', to: 'organization/roles/claims-lead', voices: [] }],
      }),
    ],
  });

  it('finds a link answer by its target, whatever words the overview gives it', () => {
    expect(markOf(index, 'organization/decisions/refund-limit', 'decided_by', answer({ answer: 'The claims lead' })))
      .toEqual({ step: 'thin', reason: { kind: 'voices', voices: 1, newest: '2026-12-03', fresh: true, windowDays: 30 } });
  });

  it('finds a literal answer by its words, and says when its newest claim is no longer fresh', () => {
    expect(markOf(index, 'organization/decisions/refund-limit', 'fact:team size', answer({ answer: 'twelve', to: null })))
      .toEqual({ step: 'firm', reason: { kind: 'voices', voices: 0, newest: '2026-10-01', fresh: false, windowDays: 30 } });
    expect(markOf(index, 'organization/decisions/refund-limit', 'fact:team size', answer({ answer: 'eleven', to: null }))).toBeNull();
  });

  it('names every standing account where they differ', () => {
    expect(markOf(index, 'organization/decisions/refund-limit', 'owned_by', answer({ answer: 'Finance lead', to: 'organization/roles/finance-lead' }))?.reason)
      .toEqual({ kind: 'differ', answers: ['Finance lead', 'Claims lead'] });
  });

  it('gives no mark to an answer that no longer stands, or before the read has answered', () => {
    expect(markOf(index, 'organization/decisions/refund-limit', 'decided_by', answer({ standing: false, retired: 'replaced' }))).toBeNull();
    expect(markOf(certaintyIndex(null), 'organization/decisions/refund-limit', 'decided_by', answer({}))).toBeNull();
  });
});
