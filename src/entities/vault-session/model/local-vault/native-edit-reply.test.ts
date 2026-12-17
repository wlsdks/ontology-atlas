import { describe, expect, it } from 'vitest';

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

  it('names an identity refusal as the in-page writer did and drops the code', () => {
    const failure = editFailureOf('identity-history: `merged_uids:` belongs to a merge.', 'elements/a') as Error;
    expect(failure.name).toBe('VaultIdentityHistoryError');
    expect(failure.message).toBe('`merged_uids:` belongs to a merge.');
    expect((editFailureOf('already-exists: Document already exists: "b"', 'b') as Error).message).toBe(
      'Document already exists: "b"',
    );
  });
});
