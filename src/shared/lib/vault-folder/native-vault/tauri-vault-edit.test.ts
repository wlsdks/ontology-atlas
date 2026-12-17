import { describe, expect, it } from 'vitest';

import { editErrorCodeOf, keyUpdatesOf } from './tauri-vault-edit';

describe('keyUpdatesOf', () => {
  it('keeps the order of the updates and sends a map as its members', () => {
    expect(keyUpdatesOf({ title: 'A', status: null, relates: ['b'], relation_notes: { b: 'why' } })).toEqual([
      { key: 'title', value: 'A' },
      { key: 'status', value: null },
      { key: 'relates', value: ['b'] },
      { key: 'relation_notes', value: [{ key: 'b', value: 'why' }] },
    ]);
  });
});

describe('editErrorCodeOf', () => {
  it('reads a known code and nothing else', () => {
    expect(editErrorCodeOf('identity-uid: `uid:` is immutable.')).toBe('identity-uid');
    expect(editErrorCodeOf(new Error('already-exists: Document already exists: "a"'))).toBe('already-exists');
    expect(editErrorCodeOf('Vault conflict: a.md (changed on disk).')).toBeNull();
  });
});
