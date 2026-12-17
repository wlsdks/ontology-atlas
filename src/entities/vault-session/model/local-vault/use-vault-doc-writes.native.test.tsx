import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { installInvoke as installInvokeCalls, resetTauriApiMock } from '@/tests/helpers/tauri-invoke-calls';

const tauriApiMock = vi.hoisted(() => ({ runtimeAvailable: false, invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: tauriApiMock.invoke, isTauri: () => tauriApiMock.runtimeAvailable }));
vi.mock('@/entities/local-fs-handle', () => ({ verifyHandlePermission: async () => 'granted' }));

import { useVaultDocWrites } from './use-vault-doc-writes';
import { VaultConflictError } from './vault-identity-guards';
import type { VaultSessionCore } from './vault-state';

afterEach(() => resetTauriApiMock(tauriApiMock));

function renderWrites() {
  const handle = { kind: 'directory', name: 'vault', rootPath: '/vault' } as unknown as FileSystemDirectoryHandle;
  const fileHandles = new Map([['elements/a', {} as FileSystemFileHandle]]);
  const load = vi.fn(async () => undefined);
  const core = {
    setState: vi.fn(),
    stateRef: { current: { handle, manifestHandle: handle, manifest: { docs: [] }, fileHandles, example: false } },
    load,
  } as unknown as VaultSessionCore;
  return { ...renderHook(() => useVaultDocWrites(core, handle)), load };
}

describe('useVaultDocWrites in the installed app', () => {
  it('saves keys through Rust and keeps every note it wrote from becoming an outside change', async () => {
    installInvokeCalls(tauriApiMock, ({ command }) => {
      if (command !== 'vault_edit_frontmatter') throw new Error(`unexpected command: ${command}`);
      return {
        written: ['elements/a', 'domains/d'],
        referrers: [{ slug: 'domains/d', moved: [{ reference: 'elements/a', from: 'elements', to: 'capabilities' }], kept: [], failed: false }],
      };
    });
    const { result, load } = renderWrites();
    let report: Awaited<ReturnType<typeof result.current.reclassifyDoc>> | undefined;
    await act(async () => {
      report = await result.current.reclassifyDoc('elements/a', { kind: 'capability' }, { expectedMtime: 3 });
    });
    expect(report?.referrers[0]?.moved).toEqual([{ ref: 'elements/a', from: 'elements', to: 'capabilities' }]);
    expect(load).toHaveBeenCalledTimes(1);
    expect([...result.current.consumeSelfWrittenSlugs(new Set(['elements/a', 'domains/d', 'elements/z']))]).toEqual([
      'elements/a',
      'domains/d',
    ]);
  });

  it('reports a refused save as the conflict the screens show and keeps the toaster from repeating it', async () => {
    installInvokeCalls(tauriApiMock, () => {
      throw new Error('Vault conflict: elements/a.md (changed on disk). expectedMtime=3 currentMtime=9.');
    });
    const { result } = renderWrites();
    await act(async () => {
      await expect(result.current.updateFrontmatter('elements/a', { title: 'B' }, { expectedMtime: 3 })).rejects.toBeInstanceOf(
        VaultConflictError,
      );
    });
    expect([...result.current.consumeReportedConflicts(new Map([['elements/a', 9]]))]).toEqual(['elements/a']);
  });
});
