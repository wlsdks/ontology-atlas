import { describe, expect, it } from 'vitest';

import { listboxOptionId } from '@/shared/lib/list-rows/listbox-option-id';

import { arrivalSelection, offeredPairs, organizationCounts, selectionGroups, type OrganizationCounts } from './organization-lists';
import { document, overview } from './organization-overview.fixture';

const ROLE = 'organization/roles/lead';
const FOLDER = overview({
  documents: [
    document('organization/decisions/refunds', 'decision', { openQuestions: [{ text: 'Who signs above 900?', ask: ROLE }, { text: 'Is there a form?', ask: null }] }),
    document(ROLE, 'role'),
    document('organization/systems/ledger', 'system'),
  ],
  accountsDiffer: [
    { slug: 'organization/decisions/refunds', says: 'decided_by', between: ['written-said'] },
    { slug: 'organization/decisions/refunds', says: 'threshold', between: ['written-said', 'said-seen'] },
    { slug: 'organization/systems/ledger', says: 'owned_by', between: ['said-said'] },
  ],
  notKnown: [{ slug: 'organization/systems/ledger', missing: 'owned_by', lastAnswerEnded: [] }],
  pastDue: [{ slug: 'organization/commitments/access', due: '2026-11-18', state: 'promised' }],
});

describe('organizationCounts', () => {
  it('counts a place once on every pair its `between` names, and every open question as not known', () => {
    const counts = organizationCounts(FOLDER);
    expect(counts.pairs).toEqual({ 'written-said': 2, 'said-seen': 1, 'written-seen': 0, 'said-said': 1, 'written-written': 0, 'seen-seen': 0 });
    expect(counts.differ).toBe(3);
    expect(counts.notKnown).toBe(3);
    expect(counts.pastDue).toBe(1);
  });
});

describe('arrivalSelection', () => {
  const none: OrganizationCounts = {
    pairs: { 'written-said': 0, 'said-seen': 0, 'written-seen': 0, 'said-said': 0, 'written-written': 0, 'seen-seen': 0 },
    differ: 0, paper: 0, secondhand: 0, notKnown: 0, pastDue: 0,
  };
  it('takes the work of a folder that holds one, whatever its counts', () => {
    expect(arrivalSelection({ ...none, paper: 4 }, true)).toBe('work');
  });
  it('takes the pair with the most places, the menu order breaking a tie', () => {
    expect(arrivalSelection({ ...none, pairs: { ...none.pairs, 'said-seen': 2, 'written-seen': 2, 'said-said': 1 } }, false)).toBe('said-seen');
  });
  it('falls back through paper, past due, not known and secondhand to everything', () => {
    expect(arrivalSelection({ ...none, paper: 1, pastDue: 1 }, false)).toBe('paper');
    expect(arrivalSelection({ ...none, pastDue: 1, notKnown: 4 }, false)).toBe('pastDue');
    expect(arrivalSelection({ ...none, notKnown: 1, secondhand: 1 }, false)).toBe('notKnown');
    expect(arrivalSelection({ ...none, secondhand: 1 }, false)).toBe('secondhand');
    expect(arrivalSelection(none, false)).toBe('everything');
  });
});

describe('offeredPairs', () => {
  const counts = organizationCounts(FOLDER);
  it('offers only the pairs that have places, and keeps the chosen one when its last place is settled', () => {
    expect(offeredPairs(counts, 'differ')).toEqual(['written-said', 'said-seen', 'said-said']);
    expect(offeredPairs(counts, 'seen-seen')).toEqual(['written-said', 'said-seen', 'said-said', 'seen-seen']);
  });
  it('offers nothing when every place is of one pair', () => {
    expect(offeredPairs({ ...counts, pairs: { ...counts.pairs, 'said-seen': 0, 'said-said': 0 } }, 'written-said')).toEqual([]);
  });
});

describe('selectionGroups', () => {
  it('groups a pair by document, in the folder order', () => {
    const groups = selectionGroups(FOLDER, 'written-said');
    expect(groups.map((group) => [group.heading, group.rows.map((row) => row.kind === 'differ' && row.says)])).toEqual([
      [{ kind: 'document', slug: 'organization/decisions/refunds' }, ['decided_by', 'threshold']],
    ]);
  });

  it('holds each place once under Answers differ, whatever pairs it counts in', () => {
    expect(selectionGroups(FOLDER, 'differ').flatMap((group) => group.rows)).toHaveLength(3);
  });

  it('groups not known yet by the role to ask, nobody named last', () => {
    const groups = selectionGroups(FOLDER, 'notKnown');
    expect(groups.map((group) => (group.heading?.kind === 'ask' ? group.heading.slug : 'none'))).toEqual([ROLE, null]);
    expect(groups[1]!.rows.map((row) => row.kind)).toEqual(['question', 'missing']);
  });

  it('groups everything by type in the shape order', () => {
    expect(selectionGroups(FOLDER, 'everything').map((group) => group.heading?.kind === 'type' && group.heading.type)).toEqual(['role', 'system', 'decision']);
  });

  it('never gives two rows one option id, Korean slugs and repeated questions included', () => {
    const korean = overview({
      documents: [
        document('organization/roles/결제', 'role', { openQuestions: [{ text: '같은 질문', ask: null }, { text: '같은 질문', ask: null }] }),
        document('organization/roles/환불', 'role', { openQuestions: [{ text: '같은 질문', ask: null }] }),
      ],
      notKnown: [{ slug: 'organization/roles/결제', missing: 'in', lastAnswerEnded: [] }, { slug: 'organization/roles/환불', missing: 'in', lastAnswerEnded: [] }],
    });
    const ids = selectionGroups(korean, 'notKnown').flatMap((group) => group.rows.map((row) => listboxOptionId('organization-row', row.key)));
    expect(ids).toHaveLength(5);
    expect(new Set(ids).size).toBe(5);
  });
});
