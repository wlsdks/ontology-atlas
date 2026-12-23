import { describe, expect, it } from 'vitest';

import { afterTurnParts, readDifference } from './read-difference';
import { claim, document, overview } from './organization-overview.fixture';

const relation = (claims: number) => ({ says: 'held_by', one: true, answers: [{ answer: 'Kim', to: null, standing: true, retired: null, claims: Array.from({ length: claims }, () => claim()), claimIds: [] }] });

describe('readDifference', () => {
  it('counts claims added, new places that differ and unknowns that left', () => {
    const before = overview({
      documents: [document('organization/roles/lead', 'role', { relations: [relation(1)], openQuestions: [{ text: 'Who?', ask: null }] })],
      accountsDiffer: [{ slug: 'organization/roles/lead', says: 'held_by', between: ['said-said'] }],
      notKnown: [{ slug: 'organization/roles/lead', missing: 'in', lastAnswerEnded: [] }],
    });
    const after = overview({
      documents: [document('organization/roles/lead', 'role', { relations: [relation(4)] })],
      accountsDiffer: [
        { slug: 'organization/roles/lead', says: 'held_by', between: ['said-said'] },
        { slug: 'organization/roles/lead', says: 'reports_to', between: ['written-said'] },
      ],
    });
    expect(readDifference(before, after)).toEqual({ claims: 3, differ: 1, known: 2 });
  });

  it('never goes below zero when the folder lost claims while the turn ran', () => {
    const before = overview({ documents: [document('organization/roles/lead', 'role', { relations: [relation(5)] })] });
    const after = overview({ documents: [document('organization/roles/lead', 'role', { relations: [relation(2)] })] });
    expect(readDifference(before, after)).toEqual({ claims: 0, differ: 0, known: 0 });
  });

  it('counts nothing as no longer unknown for a document that left the overview', () => {
    const lead = document('organization/roles/lead', 'role', { relations: [relation(1)], openQuestions: [{ text: 'Who?', ask: null }] });
    const gone = document('organization/roles/gone', 'role', { relations: [relation(1)], openQuestions: [{ text: 'When?', ask: null }] });
    const before = overview({
      documents: [lead, gone],
      notKnown: [
        { slug: 'organization/roles/lead', missing: 'in', lastAnswerEnded: [] },
        { slug: 'organization/roles/gone', missing: 'in', lastAnswerEnded: [] },
      ],
    });
    const after = overview({ documents: [document('organization/roles/lead', 'role', { relations: [relation(1)] })] });
    expect(readDifference(before, after).known).toBe(2);
  });
});

describe('afterTurnParts', () => {
  it('leaves out each figure that is zero, and says all three when the turn changed nothing', () => {
    expect(afterTurnParts({ claims: 132, differ: 2, known: 0 })).toEqual(['claims', 'differ']);
    expect(afterTurnParts({ claims: 0, differ: 0, known: 1 })).toEqual(['known']);
    expect(afterTurnParts({ claims: 0, differ: 0, known: 0 })).toEqual(['claims', 'differ', 'known']);
  });
});
