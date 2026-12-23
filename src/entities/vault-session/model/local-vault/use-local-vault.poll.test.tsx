import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';

const tauri = vi.hoisted(() => ({
  tauriVaultPathExists: vi.fn(async () => true),
  createTauriVaultHandle: vi.fn(),
  getTauriVaultRootPath: vi.fn((h: { rootPath?: string }) => h?.rootPath),
  pickTauriVaultDirectory: vi.fn(),
  readTauriVaultTextTail: vi.fn(async () => ''),
}));

const app = vi.hoisted(() => ({ running: false, invoke: vi.fn(async (_command: string) => undefined) }));
vi.mock('@tauri-apps/api/core', async (importOriginal) => ({ ...(await importOriginal<object>()), invoke: app.invoke, isTauri: () => app.running }));

const store = vi.hoisted(() => ({
  getLocalFsHandle: vi.fn<() => Promise<LocalFsHandleRecord | undefined>>(async () => undefined),
  listRecentLocalFsHandles: vi.fn(async () => [] as LocalFsHandleRecord[]),
  putLocalFsHandle: vi.fn(async () => {}),
  touchLocalFsHandle: vi.fn(async () => {}),
  forgetRecentLocalFsHandle: vi.fn(async () => {}),
  deleteLocalFsHandle: vi.fn(async () => {}),
  verifyHandlePermission: vi.fn<() => Promise<PermissionState>>(async () => 'granted'),
}));


vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-files', () => tauri);
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-handle', () => tauri);
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-location', () => tauri);
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (importOriginal) => ({ ...(await importOriginal<object>()), ...tauri }));
vi.mock('@/entities/local-fs-handle', () => ({ CURRENT_LOCAL_FS_HANDLE_ID: 'current', ...store }));
vi.mock('@/entities/vault-session/model/held-folder/held-open', async (importOriginal) =>
  (await import('@/tests/helpers/fake-held-open')).fakedHeldOpenModule(importOriginal));

import { heldOpens } from '@/tests/helpers/fake-held-open';
import { useLocalVaultInternal } from './use-local-vault';

const sidecars = new Map<string, string>();

function folder(prefix: string): FileSystemDirectoryHandle {
  return {
    kind: 'directory',
    name: prefix || 'vault',
    getDirectoryHandle: async (name: string) => folder(prefix ? `${prefix}/${name}` : name),
    getFileHandle: async (name: string) => {
      const text = sidecars.get(prefix ? `${prefix}/${name}` : name);
      if (text === undefined) throw new DOMException('missing', 'NotFoundError');
      return { kind: 'file', name, getFile: async () => ({ text: async () => text, lastModified: 1 }) };
    },
  } as unknown as FileSystemDirectoryHandle;
}

function savedVault(rootPath?: string): LocalFsHandleRecord {
  return {
    id: 'current',
    handle: Object.assign(folder(''), { rootPath }),
    desktopRootPath: rootPath,
    name: 'vault',
    createdAt: 1,
    lastAccessedAt: 1,
  };
}

function builtVault() {
  return {
    manifest: { version: '1', generatedAt: '', docs: [], backlinkSources: {}, tags: {}, tree: { name: 'root', path: '', type: 'dir' as const } },
  };
}

async function openVault() {
  store.getLocalFsHandle.mockResolvedValue(savedVault('/Users/dana/vault'));
  const hook = renderHook(() => useLocalVaultInternal());
  await vi.waitFor(() => expect(hook.result.current.status).toBe('loaded'));
  heldOpens.check.mockClear();
  return hook;
}

const idleMinutes = async (minutes: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(minutes * 60_000);
  });
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  heldOpens.read.mockResolvedValue(builtVault());
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  heldOpens.reset();
  sidecars.clear();
});

describe('keeping an open vault current', () => {
  it('checks an idle app folder once a minute, since its watcher reports changes at once', async () => {
    await openVault();
    await idleMinutes(10);
    expect(heldOpens.check).toHaveBeenCalledTimes(10);
  });

  it('shows an edit of the first minute, which no watcher told, at the first check', async () => {
    const hook = await openVault();
    const edited = builtVault();
    heldOpens.check.mockImplementationOnce(async (open) => open.tell(edited));
    await idleMinutes(1);
    expect(hook.result.current.manifest).toBe(edited.manifest);
  });

  it('marks a quiet agent heartbeat stale when it passes five minutes, between two checks', async () => {
    const writtenBeforeOpenMs = 30_000;
    sidecars.set(
      '.ontology-atlas/agent-activity.json',
      JSON.stringify({ agent: 'claude', state: 'editing', updatedAt: new Date(Date.now() - writtenBeforeOpenMs).toISOString() }),
    );
    const hook = await openVault();
    expect(hook.result.current.agentActivityStatus.stale).toBe(false);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5 * 60_000 - writtenBeforeOpenMs + 1_000);
    });

    expect(hook.result.current.agentActivityStatus.stale).toBe(true);
  });

  it('reads only the tail of the activity log in the app', async () => {
    tauri.readTauriVaultTextTail.mockResolvedValue(
      [1, 2].map((n) => JSON.stringify({ v: 1, at: `2026-09-27T00:0${n}:00Z`, summary: `entry ${n}` })).join('\n'),
    );
    const hook = await openVault();
    const log = hook.result.current.agentActivityLog;
    expect(log.kind === 'read' ? log.entries : []).toHaveLength(2);
    expect(tauri.readTauriVaultTextTail).toHaveBeenCalledWith('/Users/dana/vault', '.ontology-atlas/activity.jsonl', 50);
  });

  it('tells a folder without an activity log from a log it could not read', async () => {
    tauri.readTauriVaultTextTail.mockRejectedValue('No such file or directory (os error 2)');
    expect((await openVault()).result.current.agentActivityLog).toEqual({ kind: 'absent' });
    tauri.readTauriVaultTextTail.mockRejectedValue('Operation not permitted (os error 1)');
    expect((await openVault()).result.current.agentActivityLog).toEqual({ kind: 'unreadable' });
  });

  it('reports a check that keeps failing once, not at every poll', async () => {
    await openVault();
    app.running = true;
    heldOpens.check.mockRejectedValue('Operation not permitted (os error 1)');
    await idleMinutes(10);
    app.running = false;
    expect(heldOpens.check).toHaveBeenCalledTimes(10);
    expect(app.invoke.mock.calls.filter(([command]) => command === 'log_webview_error')).toHaveLength(1);
  });

  it('checks the folder when the app window regains focus', async () => {
    await openVault();

    act(() => {
      window.dispatchEvent(new Event('focus'));
    });

    await vi.waitFor(() => expect(heldOpens.check).toHaveBeenCalledTimes(1));
    expect(heldOpens.opens).toHaveLength(1);
  });

  it('keeps the screen of a folder that is gone, says so, and reads it again once it is back', async () => {
    const hook = await openVault();
    const shown = hook.result.current.manifest;
    expect(hook.result.current.folderGone).toBe(false);

    tauri.tauriVaultPathExists.mockRejectedValue('No such file or directory (os error 2)');
    act(() => heldOpens.opens.at(-1)?.fail('folder-gone'));
    expect(hook.result.current).toMatchObject({ folderGone: true, status: 'loaded', manifest: shown });
    await act(() => hook.result.current.refresh());
    expect(hook.result.current).toMatchObject({ folderGone: true, status: 'loaded', manifest: shown });
    expect(heldOpens.check).not.toHaveBeenCalled();

    const back = builtVault();
    heldOpens.read.mockResolvedValue(back);
    tauri.tauriVaultPathExists.mockResolvedValue(true);
    await act(async () => void (await vi.advanceTimersByTimeAsync(6_000)));
    expect(hook.result.current).toMatchObject({ folderGone: false, status: 'loaded', manifest: back.manifest });
  });

  it('notices on its own check a folder whose going no watcher told', async () => {
    const hook = await openVault();
    tauri.tauriVaultPathExists.mockResolvedValue(false);
    await idleMinutes(1);
    expect(hook.result.current.folderGone).toBe(true);
  });
});
