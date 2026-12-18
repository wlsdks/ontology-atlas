import { afterEach, expect, it, vi } from 'vitest';

import { installInvoke, resetTauriApiMock } from '../../../../../tests/helpers/tauri-invoke-calls';

const tauriApiMock = vi.hoisted(() => ({ runtimeAvailable: false, invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: tauriApiMock.invoke, isTauri: () => tauriApiMock.runtimeAvailable }));

import { readSourceOutline, readSourcePassage, readSourceUnits } from '@/shared/lib/library/source-text-client';
import { createTauriVaultHandle, tauriVaultFileHandleAt } from '@/shared/lib/vault-folder/native-vault/tauri-vault-handle';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

afterEach(() => {
  resetTauriApiMock(tauriApiMock);
  // Test files share a worker, where a left-over `window` reads as a browser.
  vi.unstubAllGlobals();
});

it('asks for a source at the place its own handle reads, in a vault opened inside a larger repository', async () => {
  vi.stubGlobal('window', globalThis);
  const calls = installInvoke(tauriApiMock, ({ command }) => {
    if (command === 'read_vault_binary_file') return new ArrayBuffer(8);
    return {};
  });
  const vault = createTauriVaultHandle('/repo/docs/ontology');
  // The open folder makes a source's handle at the path Rust listed it under.
  const source = { relativePath: 'sources/finance/fees.csv', handle: tauriVaultFileHandleAt(vault, 'sources/finance/fees.csv')! };
  await source.handle.getFile();
  const { args } = calls.at(-1)!;
  expect(args).toEqual({ rootPath: '/repo/docs/ontology', relativePath: 'sources/finance/fees.csv' });

  calls.length = 0;
  const root = getTauriVaultRootPath(vault)!;
  await readSourceUnits(root, source.relativePath);
  await readSourcePassage(root, source.relativePath, 'r2');
  await readSourceOutline(root, source.relativePath);
  expect(calls).toEqual([
    { command: 'read_source_units', args },
    { command: 'read_source_passage', args: { ...args, anchor: 'r2' } },
    { command: 'read_source_outline', args },
  ]);
});

it('refuses outside the app, where no folder is open', async () => {
  await expect(readSourceUnits('/vault', 'sources/a.txt')).rejects.toMatchObject({ code: 'no-runtime' });
  expect(tauriApiMock.invoke).not.toHaveBeenCalled();
});
