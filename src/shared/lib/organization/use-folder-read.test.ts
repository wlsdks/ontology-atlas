import { describe, expect, it } from 'vitest';

import type { OrganizationMeasures } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { settleFolderRead } from './use-folder-read';

const READ: OrganizationMeasures = { goals: [{ slug: 'organization/goals/faster', title: 'Faster', measures: [] }], goalsWithout: [] };

describe('what a finished folder read leaves', () => {
  it('keeps the last answer when a re-read of the same folder fails, and names the failure', () => {
    const good = settleFolderRead(null, '/acme', { value: READ });
    expect(settleFolderRead(good, '/acme', { failure: 'io: gone' })).toEqual({ rootPath: '/acme', value: READ, failure: 'io: gone' });
  });

  it('keeps nothing when the first read fails, or when the answer kept belongs to another folder', () => {
    expect(settleFolderRead(null, '/acme', { failure: 'io: gone' }).value).toBeNull();
    const other = settleFolderRead(null, '/other', { value: READ });
    expect(settleFolderRead(other, '/acme', { failure: 'io: gone' }).value).toBeNull();
  });

  it('clears an earlier failure once a read answers', () => {
    const failed = settleFolderRead(null, '/acme', { failure: 'io: gone' });
    expect(settleFolderRead(failed, '/acme', { value: READ })).toEqual({ rootPath: '/acme', value: READ, failure: null });
  });
});
