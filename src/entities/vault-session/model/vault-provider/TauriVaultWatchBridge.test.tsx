import { act, render } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * Risk path — TauriVaultWatchBridge's mapping from a Rust file-watcher event to a poll trigger.
 *
 * On desktop it is the only path making the screen follow the instant an agent writes to disk. Wired
 * wrongly it either leaves the screen stale when an OS event arrives (editing on stale data until the
 * next save conflicts) or, in the other direction, registers duplicate listeners so several refreshes
 * overlap.
 */

const tauriMocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  listen: vi.fn(),
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: tauriMocks.invoke,
  isTauri: () => true,
}));

/** Starts of the watcher only: a failed start also writes its reason to the app log through `invoke`. */
const watchStarts = () => tauriMocks.invoke.mock.calls.filter(([command]) => command === 'start_vault_watch').length;

vi.mock('@tauri-apps/api/event', () => ({
  listen: tauriMocks.listen,
}));

const tauriFsMocks = vi.hoisted(() => ({
  getTauriVaultRootPath: vi.fn(() => null as string | null),
}));

vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', () => ({
  getTauriVaultRootPath: tauriFsMocks.getTauriVaultRootPath,
}));

const gitLook = vi.hoisted(() => ({ historyMoved: vi.fn() }));
vi.mock('@/shared/lib/open-vault/git-look', () => gitLook);

const localVaultMocks = vi.hoisted(() => ({
  useLocalVault: vi.fn(),
}));

vi.mock('./local-vault-context', () => ({
  useLocalVault: localVaultMocks.useLocalVault,
  useLocalVaultState: localVaultMocks.useLocalVault,
  useLocalVaultActions: localVaultMocks.useLocalVault,
}));

import { TauriVaultWatchBridge } from './TauriVaultWatchBridge';

function fakeHandle(name = 'vault'): FileSystemDirectoryHandle {
  return { kind: 'directory', name } as unknown as FileSystemDirectoryHandle;
}

afterEach(() => {
  vi.clearAllMocks();
  tauriFsMocks.getTauriVaultRootPath.mockReturnValue(null);
});

describe('TauriVaultWatchBridge', () => {
  it('leaves the file watcher off for a folder with no native path; the 5-second polling covers it', () => {
    localVaultMocks.useLocalVault.mockReturnValue({
      status: 'loaded',
      handle: fakeHandle(),
      applyVaultChangeBatch: vi.fn(),
    });

    render(<TauriVaultWatchBridge />);

    expect(tauriMocks.invoke).not.toHaveBeenCalled();
    expect(tauriMocks.listen).not.toHaveBeenCalled();
  });

  it('starts the file watcher and subscribes to vault-changed events on the Tauri runtime when loaded', async () => {
    tauriFsMocks.getTauriVaultRootPath.mockReturnValue('/Users/me/vault');
    tauriMocks.invoke.mockResolvedValue(undefined);
    const unlisten = vi.fn();
    tauriMocks.listen.mockResolvedValue(unlisten);
    localVaultMocks.useLocalVault.mockReturnValue({
      status: 'loaded',
      handle: fakeHandle(),
      applyVaultChangeBatch: vi.fn(),
    });

    render(<TauriVaultWatchBridge />);

    await waitFor(() =>
      expect(tauriMocks.invoke).toHaveBeenCalledWith('start_vault_watch', {
        rootPath: '/Users/me/vault',
      }),
    );
    await waitFor(() => expect(tauriMocks.listen).toHaveBeenCalledWith('vault-changed', expect.any(Function)));
  });

  it('hands each batch for the watched folder to the vault with its handle, a malformed one as a rescan, and drops another folder\'s', async () => {
    tauriFsMocks.getTauriVaultRootPath.mockReturnValue('/Users/me/vault');
    // The watcher answers with the canonical root its batches name.
    tauriMocks.invoke.mockResolvedValue('/private/Users/me/vault');
    const applyVaultChangeBatch = vi.fn(async () => {});
    let capturedHandler: ((event: { payload: unknown }) => void) | null = null;
    tauriMocks.listen.mockImplementation(async (event: string, handler: (event: { payload: unknown }) => void) => {
      if (event === 'vault-changed') capturedHandler = handler;
      return vi.fn();
    });
    const handle = fakeHandle();
    localVaultMocks.useLocalVault.mockReturnValue({
      status: 'loaded',
      handle,
      applyVaultChangeBatch,
    });

    render(<TauriVaultWatchBridge />);

    await waitFor(() => expect(capturedHandler).not.toBeNull());
    const changes = [{ path: 'notes/a.md', kind: 'file', lastModified: 7, size: 3 }];
    const batch = { root: '/private/Users/me/vault', rescan: false, changes };
    act(() => {
      capturedHandler?.({ payload: { root: '/Users/me/previous', rescan: false, changes } });
      capturedHandler?.({ payload: { root: '/Users/me/previous', rescan: true, changes: [] } });
      capturedHandler?.({ payload: batch });
      capturedHandler?.({ payload: null });
    });

    await waitFor(() => expect(applyVaultChangeBatch).toHaveBeenCalledTimes(2));
    expect(applyVaultChangeBatch).toHaveBeenNthCalledWith(1, batch, handle);
    expect(applyVaultChangeBatch).toHaveBeenNthCalledWith(2, { root: null, rescan: true, changes: [] }, handle);
  });

  it('has Git looked at again when a commit moves the history of the watched folder, not of another', async () => {
    tauriFsMocks.getTauriVaultRootPath.mockReturnValue('/Users/me/vault');
    tauriMocks.invoke.mockResolvedValue('/private/Users/me/vault');
    let moved: ((event: { payload: unknown }) => void) | null = null;
    const unlisten = vi.fn();
    tauriMocks.listen.mockImplementation(async (event: string, handler: (event: { payload: unknown }) => void) => {
      if (event === 'vault-history-moved') moved = handler;
      return unlisten;
    });
    localVaultMocks.useLocalVault.mockReturnValue({ status: 'loaded', handle: fakeHandle(), applyVaultChangeBatch: vi.fn() });
    const { unmount } = render(<TauriVaultWatchBridge />);
    await waitFor(() => expect(moved).not.toBeNull());
    moved!({ payload: '/Users/me/previous' });
    expect(gitLook.historyMoved).not.toHaveBeenCalled();
    moved!({ payload: '/private/Users/me/vault' });
    expect(gitLook.historyMoved).toHaveBeenCalledTimes(1);
    unmount();
    expect(unlisten).toHaveBeenCalledTimes(2);
  });

  it('follows the latest change handler without resubscribing while status and root stay', async () => {
    tauriFsMocks.getTauriVaultRootPath.mockReturnValue('/Users/me/vault');
    tauriMocks.invoke.mockResolvedValue(undefined);
    let capturedHandler: ((event: { payload: unknown }) => void) | null = null;
    tauriMocks.listen.mockImplementation(async (event: string, handler: (event: { payload: unknown }) => void) => {
      if (event === 'vault-changed') capturedHandler = handler;
      return vi.fn();
    });
    const firstApply = vi.fn(async () => false);
    const secondApply = vi.fn(async () => false);
    localVaultMocks.useLocalVault.mockReturnValue({
      status: 'loaded',
      handle: fakeHandle(),
      applyVaultChangeBatch: firstApply,
    });

    const { rerender } = render(<TauriVaultWatchBridge />);
    await waitFor(() => expect(tauriMocks.listen).toHaveBeenCalledTimes(2));

    // A re-render where only the `applyVaultChangeBatch` reference changes while status and handle stay —
    // common after every load(). It must not resubscribe (call listen again).
    localVaultMocks.useLocalVault.mockReturnValue({
      status: 'loaded',
      handle: fakeHandle(),
      applyVaultChangeBatch: secondApply,
    });
    rerender(<TauriVaultWatchBridge />);

    expect(tauriMocks.listen).toHaveBeenCalledTimes(2); // no resubscribe

    act(() => {
      capturedHandler?.({ payload: { rescan: true, changes: [] } });
    });
    await waitFor(() => expect(secondApply).toHaveBeenCalledTimes(1));
    expect(firstApply).not.toHaveBeenCalled();
  });

  it('does not throw when invoke fails (permission denied and the like) and writes why to the app log; the polling fallback must keep covering', async () => {
    tauriFsMocks.getTauriVaultRootPath.mockReturnValue('/Users/me/vault');
    tauriMocks.invoke.mockRejectedValue(new Error('permission denied'));
    localVaultMocks.useLocalVault.mockReturnValue({
      status: 'loaded',
      handle: fakeHandle(),
      applyVaultChangeBatch: vi.fn(),
    });

    expect(() => render(<TauriVaultWatchBridge />)).not.toThrow();
    await waitFor(() =>
      expect(tauriMocks.invoke).toHaveBeenCalledWith(
        'log_webview_error',
        expect.objectContaining({ message: 'permission denied', kind: 'unhandledrejection' }),
      ),
    );
    expect(tauriMocks.invoke).toHaveBeenCalledWith('start_vault_watch', expect.anything());
    expect(tauriMocks.listen).not.toHaveBeenCalled();
  });

  it('asks for the watcher again every minute and on focus while visible, with one subscription, until the folder is left', async () => {
    vi.useFakeTimers();
    try {
      tauriFsMocks.getTauriVaultRootPath.mockReturnValue('/Users/me/vault');
      // The first start fails, as on a folder that is not mounted yet.
      tauriMocks.invoke.mockRejectedValueOnce(new Error('not mounted')).mockResolvedValue('/Users/me/vault');
      tauriMocks.listen.mockResolvedValue(vi.fn());
      localVaultMocks.useLocalVault.mockReturnValue({ status: 'loaded', handle: fakeHandle(), applyVaultChangeBatch: vi.fn() });
      const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');

      const { unmount } = render(<TauriVaultWatchBridge />);
      await vi.advanceTimersByTimeAsync(0);
      expect(tauriMocks.listen).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(60_000);
      window.dispatchEvent(new Event('focus'));
      await vi.advanceTimersByTimeAsync(0);
      expect(watchStarts()).toBe(3);
      expect(tauriMocks.listen).toHaveBeenCalledTimes(2);

      visibility.mockReturnValue('hidden');
      await vi.advanceTimersByTimeAsync(60_000);
      visibility.mockReturnValue('visible');
      unmount();
      window.dispatchEvent(new Event('focus'));
      await vi.advanceTimersByTimeAsync(60_000);
      expect(watchStarts()).toBe(3);
      visibility.mockRestore();
    } finally {
      vi.useRealTimers();
    }
  });
});
