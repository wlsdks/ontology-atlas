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

  it('owes a later outside change its notice, and clears the record it answered', async () => {
    installInvokeCalls(tauriApiMock, () => {
      throw new Error('Vault conflict: elements/a.md (changed on disk). expectedMtime=3 currentMtime=9.');
    });
    const { result } = renderWrites();
    await act(async () => {
      await expect(result.current.updateFrontmatter('elements/a', { title: 'B' }, { expectedMtime: 3 })).rejects.toThrow();
    });
    expect([...result.current.consumeReportedConflicts(new Map([['elements/a', 10]]))]).toEqual([]);
    expect([...result.current.consumeReportedConflicts(new Map([['elements/a', 9]]))]).toEqual([]);
  });

  it('moves a note through Rust and reports a referrer it could not write', async () => {
    installInvokeCalls(tauriApiMock, ({ command, args }) => {
      if (command !== 'vault_edit_rename') throw new Error(`unexpected command: ${command}`);
      expect(args).toMatchObject({ rootPath: '/vault', oldSlug: 'elements/a', newSlug: 'capabilities/a', moveReferrers: true, preview: false });
      return { written: ['capabilities/a'], referrers: [{ slug: 'domains/d', moved: [], kept: [], failed: true }] };
    });
    const { result, load } = renderWrites();
    let report: Awaited<ReturnType<typeof result.current.renameDoc>> | undefined;
    await act(async () => {
      report = await result.current.renameDoc('elements/a', 'capabilities/a', {
        frontmatterUpdates: { kind: 'capability' },
        rewriteBacklinks: true,
      });
    });
    expect(report?.referrers.filter((row) => row.failed).map((row) => row.slug)).toEqual(['domains/d']);
    expect(load).toHaveBeenCalledTimes(1);
    expect([...result.current.consumeSelfWrittenSlugs(new Set(['capabilities/a', 'elements/a']))]).toEqual(['capabilities/a']);
  });

  it('previews a kind change without writing, marking or reloading anything', async () => {
    installInvokeCalls(tauriApiMock, ({ command, args }) => {
      expect(command).toBe('vault_edit_frontmatter');
      expect(args).toMatchObject({ slug: 'elements/a', moveReferrers: true, preview: true });
      return { written: [], referrers: [{ slug: 'domains/d', moved: [{ reference: 'elements/a', from: 'elements', to: 'capabilities' }], kept: [], failed: false }] };
    });
    const { result, load } = renderWrites();
    const report = await result.current.previewKindChange('elements/a', 'elements/a', 'capability');
    expect(report.referrers.map((row) => row.slug)).toEqual(['domains/d']);
    expect(load).not.toHaveBeenCalled();
  });

  it('saves a body and creates a note through Rust, each marked as its own write', async () => {
    installInvokeCalls(tauriApiMock, ({ command, args }) => {
      if (command === 'vault_edit_body') {
        expect(args).toMatchObject({ slug: 'elements/a', body: 'New.\n', expectedText: 'old' });
        return { written: ['elements/a'], referrers: [] };
      }
      if (command === 'vault_edit_new_file') return { slug: 'elements/b', text: '---\nkind: element\n---\n' };
      throw new Error(`unexpected command: ${command}`);
    });
    const { result } = renderWrites();
    await act(async () => {
      await result.current.saveDocBody('elements/a', 'New.\n', { expectedText: 'old' });
      await result.current.createNodeDoc({ kind: 'element', title: 'B', displayNames: [] });
    });
    expect([...result.current.consumeSelfWrittenSlugs(new Set(['elements/a', 'elements/b']))]).toEqual([
      'elements/a',
      'elements/b',
    ]);
  });
});
