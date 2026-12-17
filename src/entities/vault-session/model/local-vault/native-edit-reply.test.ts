import { describe, expect, it } from 'vitest';

import { failureCodeOf, failureDetailOf } from '@/shared/lib/failures/failure-code';

import { editFailureOf, referrerReportOf } from './native-edit-reply';
import { VaultConflictError } from './vault-identity-guards';

describe('referrerReportOf', () => {
  it('names each referrer with what moved, what stayed and whether it failed', () => {
    expect(
      referrerReportOf({
        written: ['elements/b', 'domains/d'],
        referrers: [
          { slug: 'domains/d', moved: [{ reference: 'elements/b', from: 'elements', to: 'capabilities' }], kept: [], failed: false },
          { slug: 'domains/e', moved: [], kept: [{ reference: 'elements/b', key: 'domain' }], failed: true },
        ],
      }),
    ).toEqual({
      referrers: [
        { slug: 'domains/d', moved: [{ ref: 'elements/b', from: 'elements', to: 'capabilities' }], kept: [], failed: false },
        { slug: 'domains/e', moved: [], kept: [{ ref: 'elements/b', key: 'domain' }], failed: true },
      ],
    });
  });
});

describe('editFailureOf', () => {
  it('turns the conflict sentence into the conflict the screens know', () => {
    const failure = editFailureOf(
      'Vault conflict: elements/a.md (changed on disk). expectedMtime=4 currentMtime=5.',
      'elements/a',
    );
    expect(failure).toBeInstanceOf(VaultConflictError);
    expect(failure).toMatchObject({ slug: 'elements/a', expectedMtime: 4, currentMtime: 5 });
  });

  it('names an identity refusal as the in-page writer did and keeps the code apart from its English', () => {
    const failure = editFailureOf('identity-history: `merged_uids:` belongs to a merge.', 'elements/a');
    expect(failure).toMatchObject({
      name: 'VaultIdentityHistoryError',
      code: 'identity-history',
      detail: '`merged_uids:` belongs to a merge.',
    });
    expect(failureCodeOf(editFailureOf('already-exists: Document already exists: "b"', 'b'))).toBe('already-exists');
    expect(failureDetailOf(editFailureOf('already-exists: Document already exists: "b"', 'b'))).toBe(
      'Document already exists: "b"',
    );
  });
});
