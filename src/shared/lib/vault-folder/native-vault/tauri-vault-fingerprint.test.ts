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

import { nativeVaultFileHashes, nativeVaultFileHashResults, VAULT_HASHES_PER_CALL } from './tauri-vault-fingerprint';

afterEach(() => resetTauriApiMock(tauriApiMock));

describe('hashing files in the app', () => {
  it('asks a long list in several calls and answers about every file', async () => {
    tauriApiMock.runtimeAvailable = true;
    tauriApiMock.invoke.mockImplementation(async (_command: string, { relativePaths }: { relativePaths: string[] }) =>
      relativePaths.map((relativePath) => ({ relativePath, sha256: relativePath === 'sources/0.md' ? null : `hash of ${relativePath}` })));
    const paths = Array.from({ length: VAULT_HASHES_PER_CALL + 1 }, (_, index) => `sources/${index}.md`);
    const results = await nativeVaultFileHashResults('/vault', paths);
    expect([...results!.keys()]).toEqual(paths);
    expect(results!.get('sources/0.md')).toBeNull();
    expect(tauriApiMock.invoke.mock.calls.map(([, args]) => args.relativePaths.length)).toEqual([VAULT_HASHES_PER_CALL, 1]);
    const readable = await nativeVaultFileHashes('/vault', paths);
    expect(readable!.size).toBe(VAULT_HASHES_PER_CALL);
  });
});
