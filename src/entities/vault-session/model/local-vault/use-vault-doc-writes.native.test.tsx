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

function renderWrites({ folderIsGone = false } = {}) {
  const handle = { kind: 'directory', name: 'vault', rootPath: '/vault' } as unknown as FileSystemDirectoryHandle;
  const fileHandles = new Map([['elements/a', {} as FileSystemFileHandle]]);
  const load = vi.fn(async () => undefined);
  const core = {
    setState: vi.fn(),
    stateRef: { current: { handle, manifestHandle: handle, manifest: { docs: [] }, fileHandles, example: false } },
    heldIdentity: () => ({ openId: 1, revision: 4 }),
    load,
  } as unknown as VaultSessionCore;
  return { ...renderHook(() => useVaultDocWrites(core, handle, async () => folderIsGone)), load };
}

describe('useVaultDocWrites in the installed app', () => {
  it('saves keys through Rust, waits for the revision after the one held, and marks nothing itself', async () => {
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
    expect(load).toHaveBeenCalledWith(expect.anything(), { before: { openId: 1, revision: 4 } });
    expect([...result.current.consumeSelfWrittenSlugs(new Set(['elements/a', 'domains/d']))]).toEqual([]);
  });

  it('knows its own write under a name the disk holds decomposed, as macOS files often are', () => {
    const { result } = renderWrites();
    const listed = 'organization/rules/견적';
    act(() => result.current.markSelfWrite(listed.normalize('NFD')));
    expect([...result.current.selfEditTimestamps.keys()]).toEqual([listed]);
    expect([...result.current.consumeSelfWrittenSlugs(new Set([listed]))]).toEqual([listed]);
    act(() => { result.current.markSelfWrite(listed); result.current.unmarkSelfWrite(listed.normalize('NFD')); });
    expect(result.current.consumeSelfWrittenSlugs(new Set([listed])).size).toBe(0);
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

  it('says the folder is gone where a write into it failed for a missing file', async () => {
    installInvokeCalls(tauriApiMock, () => {
      throw 'No such file or directory (os error 2)';
    });
    const { result } = renderWrites({ folderIsGone: true });
    const gone = { code: 'vault-path-missing' };
    await expect(result.current.saveDocBody('elements/a', 'New.\n', { expectedText: 'old' })).rejects.toMatchObject(gone);
    await expect(result.current.createNodeDoc({ kind: 'element', title: 'B' } as never)).rejects.toMatchObject(gone);
  });

  it('says which file the operating system would not let it save', async () => {
    installInvokeCalls(tauriApiMock, () => {
      throw 'Permission denied (os error 13)';
    });
    const { result } = renderWrites();
    const refusal = { code: 'write-refused', detail: 'elements/a.md' };
    await expect(result.current.saveDocBody('elements/a', 'New.\n', { expectedText: 'old' })).rejects.toMatchObject(refusal);
    await expect(result.current.updateFrontmatter('elements/a', { title: 'B' }, { expectedMtime: 3 })).rejects.toMatchObject(refusal);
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
      expect(args).toMatchObject({ rootPath: '/vault', oldSlug: 'elements/a', newSlug: 'capabilities/a', moveReferrers: true, of: { seenAt: 3 } });
      return { written: ['capabilities/a'], referrers: [{ slug: 'domains/d', moved: [], kept: [], failed: true }] };
    });
    const { result, load } = renderWrites();
    let report: Awaited<ReturnType<typeof result.current.renameDoc>> | undefined;
    await act(async () => {
      report = await result.current.renameDoc('elements/a', 'capabilities/a', {
        expectedMtime: 3,
        frontmatterUpdates: { kind: 'capability' },
        rewriteBacklinks: true,
      });
    });
    expect(report?.referrers.filter((row) => row.failed).map((row) => row.slug)).toEqual(['domains/d']);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('previews a kind change without writing, marking or reloading anything', async () => {
    installInvokeCalls(tauriApiMock, ({ command, args }) => {
      expect(command).toBe('vault_edit_frontmatter');
      expect(args).toMatchObject({ slug: 'elements/a', moveReferrers: true, of: 'preview' });
      return { written: [], referrers: [{ slug: 'domains/d', moved: [{ reference: 'elements/a', from: 'elements', to: 'capabilities' }], kept: [], failed: false }] };
    });
    const { result, load } = renderWrites();
    const report = await result.current.previewKindChange('elements/a', 'elements/a', 'capability');
    expect(report.referrers.map((row) => row.slug)).toEqual(['domains/d']);
    expect(load).not.toHaveBeenCalled();
  });

  it('saves a body and creates a note through Rust', async () => {
    installInvokeCalls(tauriApiMock, ({ command, args }) => {
      if (command === 'vault_edit_body') {
        expect(args).toMatchObject({ slug: 'elements/a', body: 'New.\n', expectedText: 'old' });
        return { written: ['elements/a'], text: 'New.\n', referrers: [] };
      }
      if (command === 'vault_edit_frontmatter') return { written: [], referrers: [] };
      if (command === 'vault_edit_new_file') return { slug: 'elements/b', text: '---\nkind: element\n---\n' };
      throw new Error(`unexpected command: ${command}`);
    });
    const { result, load } = renderWrites();
    await act(async () => {
      expect(await result.current.saveDocBody('elements/a', 'New.\n', { expectedText: 'old' })).toBe('New.\n');
      expect(await result.current.updateFrontmatter('elements/a', { title: 'A' }, { expectedMtime: 3 })).toBe(false);
      await result.current.createNodeDoc({ kind: 'element', title: 'B', displayNames: [] });
    });
    expect(load).toHaveBeenCalledTimes(2);
  });
});
