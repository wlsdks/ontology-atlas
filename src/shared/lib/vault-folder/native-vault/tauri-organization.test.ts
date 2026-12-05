import { describe, expect, it } from 'vitest';

import { codedFailure } from '@/shared/lib/failures/failure-code';

import { organizationErrorCode } from './tauri-organization';

describe('organizationErrorCode', () => {
  it('reads the code a command rejected with, bare or with its detail, and a coded failure', () => {
    expect(organizationErrorCode('organization-file-changed')).toBe('organization-file-changed');
    expect(organizationErrorCode('organization-ruling-refused: organization/roles/a.md')).toBe('organization-ruling-refused');
    expect(organizationErrorCode(codedFailure('organization-not-utf8', 'organization/a.md'))).toBe('organization-not-utf8');
  });

  it('tells a hand-write code from a longer one it begins', () => {
    expect(organizationErrorCode('organization-hand-title: empty')).toBe('organization-hand-title');
    expect(organizationErrorCode('organization-hand-title-taken: organization/roles/a')).toBe('organization-hand-title-taken');
    expect(organizationErrorCode('organization-hand-written-by-hand')).toBe('organization-hand-written-by-hand');
    expect(organizationErrorCode('organization-hand-not-a-number: about 9')).toBe('organization-hand-not-a-number');
    expect(organizationErrorCode('organization-hand-sample: 0')).toBe('organization-hand-sample');
  });

  it('is null for any other failure, and for an Error whose message only looks like a code', () => {
    expect(organizationErrorCode('io: the disk is full')).toBeNull();
    expect(organizationErrorCode('organization-file-changedx')).toBeNull();
    expect(organizationErrorCode(new Error('organization-file-changed: x'))).toBeNull();
    expect(organizationErrorCode(null)).toBeNull();
  });
});
