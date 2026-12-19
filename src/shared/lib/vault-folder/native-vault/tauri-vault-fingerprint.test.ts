import { afterEach, describe, expect, it, vi } from 'vitest';

import { resetTauriApiMock } from '../../../../../tests/helpers/tauri-invoke-calls';

const tauriApiMock = vi.hoisted(() => ({
  runtimeAvailable: false,
  invoke: vi.fn(),
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: tauriApiMock.invoke,
  isTauri: () => tauriApiMock.runtimeAvailable,
}));

import { FILES_PER_HASH_CALL_MAX } from '@/shared/lib/open-vault/library-protocol';

import { nativeVaultFileHashes, nativeVaultFileHashResults } from './tauri-vault-fingerprint';

afterEach(() => resetTauriApiMock(tauriApiMock));

describe('hashing files in the app', () => {
  it('asks a long list in several calls and answers about every file', async () => {
    tauriApiMock.runtimeAvailable = true;
    tauriApiMock.invoke.mockImplementation(async (_command: string, { relativePaths }: { relativePaths: string[] }) =>
      relativePaths.map((relativePath) => ({ relativePath, sha256: relativePath === 'sources/0.md' ? null : `hash of ${relativePath}` })));
    const paths = Array.from({ length: FILES_PER_HASH_CALL_MAX + 1 }, (_, index) => `sources/${index}.md`);
    const results = await nativeVaultFileHashResults('/vault', paths);
    expect([...results!.keys()]).toEqual(paths);
    expect(results!.get('sources/0.md')).toBeNull();
    expect(tauriApiMock.invoke.mock.calls.map(([, args]) => args.relativePaths.length)).toEqual([FILES_PER_HASH_CALL_MAX, 1]);
    const readable = await nativeVaultFileHashes('/vault', paths);
    expect(readable!.size).toBe(FILES_PER_HASH_CALL_MAX);
  });
});
