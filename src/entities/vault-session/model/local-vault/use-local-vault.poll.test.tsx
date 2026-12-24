import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';
import type { ActivityLog, HeartbeatRead } from '@/shared/contract/vault';
import { invokeOf, type OperationFakes } from '@/tests/helpers/fake-operations';

const tauri = vi.hoisted(() => ({
  tauriVaultPathExists: vi.fn(async () => true),
  createTauriVaultHandle: vi.fn(),
  getTauriVaultRootPath: vi.fn((h: { rootPath?: string }) => h?.rootPath),
  pickTauriVaultDirectory: vi.fn(),
}));

const app = vi.hoisted(() => ({ running: false, invoke: vi.fn(async (_command: string, _input?: unknown): Promise<unknown> => undefined) }));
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

import { useGitLook } from '@/shared/lib/open-vault/git-look';
import { heldOpens } from '@/tests/helpers/fake-held-open';
import { useLocalVaultInternal } from './use-local-vault';
import { recordAnswer } from '../../../../../scripts/design/look/source-text-program.mjs';

/** A folder that holds no record, but for those `told` answers. */
const answers = (told: OperationFakes = {}) =>
  invokeOf({ vault_activity_log: () => ({ kind: 'absent' }), vault_agent_heartbeat: () => ({ kind: 'absent' }), vault_agent_work: () => ({ kind: 'absent' }), ...told }, () => undefined);
const heartbeatOf = (written: object) => recordAnswer('vault_agent_heartbeat', JSON.stringify(written)) as Promise<HeartbeatRead>;

const folder = {
  kind: 'directory',
  name: 'vault',
  getDirectoryHandle: async () => folder,
  getFileHandle: async () => {
    throw new DOMException('missing', 'NotFoundError');
  },
} as unknown as FileSystemDirectoryHandle;

function savedVault(rootPath?: string): LocalFsHandleRecord {
  return {
    id: 'current',
    handle: Object.assign({ ...folder }, { rootPath }),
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
  app.invoke.mockImplementation(answers());
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  heldOpens.read.mockResolvedValue(builtVault());
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  heldOpens.reset();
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
    const updatedAt = new Date(Date.now() - writtenBeforeOpenMs).toISOString();
    const told = await heartbeatOf({ agent: 'claude', state: 'editing', updatedAt });
    app.invoke.mockImplementation(answers({ vault_agent_heartbeat: () => told }));
    const hook = await openVault();
    expect(hook.result.current.agentActivityStatus).toMatchObject({ kind: 'written', stale: false });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5 * 60_000 - writtenBeforeOpenMs + 1_000);
    });

    expect(hook.result.current.agentActivityStatus).toMatchObject({ kind: 'written', stale: true });
  });

  it('shows the activity log as Rust tells it, its counts too, and names the vault alone', async () => {
    const at = '2026-09-27T00:01:00.000Z';
    const log: ActivityLog = { kind: 'read', entries: [{ at, tool: 'add_concept', target: 'domains/shop', summary: 'add shop', agent: null, why: null }], newer: 2, damaged: 1 };
    app.invoke.mockImplementation(answers({ vault_activity_log: () => log }));
    const hook = await openVault();
    expect(hook.result.current.agentActivityLog).toEqual(log);
    expect(app.invoke).toHaveBeenCalledWith('vault_activity_log', { vaultPath: '/Users/dana/vault' });
  });

  it('keeps the state of an agent that finished while a slower check of the folder was still reading', async () => {
    const heartbeat = (state: string) => heartbeatOf({ agent: 'claude', state, updatedAt: new Date().toISOString() });
    const [working, finished] = [await heartbeat('editing'), await heartbeat('complete')];
    let told = working;
    let endLog = () => undefined as void;
    const hook = await openVault();
    app.invoke.mockImplementation(answers({
      vault_activity_log: async () => {
        await new Promise<void>((resolve) => { endLog = resolve; });
        return { kind: 'absent' };
      },
      vault_agent_heartbeat: () => told,
    }));
    app.invoke.mockClear();
    let check = Promise.resolve();
    act(() => void (check = hook.result.current.refresh()));
    await vi.waitFor(() => expect(app.invoke).toHaveBeenCalledWith('vault_agent_heartbeat', expect.anything()));
    told = finished;
    const changes = [{ path: '.ontology-atlas/agent-activity.json', kind: 'file' as const, lastModified: 2, size: 4 }];
    await act(() => hook.result.current.applyVaultChangeBatch({ root: '/Users/dana/vault', rescan: false, changes }, hook.result.current.handle!));
    expect(hook.result.current.agentActivityStatus).toMatchObject({ heartbeat: { state: 'complete' } });
    await act(async () => {
      endLog();
      await check;
    });
    expect(hook.result.current.agentActivityStatus).toMatchObject({ heartbeat: { state: 'complete' } });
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

  it('says within seconds that the folder was moved while the window kept the focus', async () => {
    const hook = await openVault();
    tauri.tauriVaultPathExists.mockResolvedValue(false);
    await act(async () => void (await vi.advanceTimersByTimeAsync(6_000)));
    expect(hook.result.current.folderGone).toBe(true);
    expect(heldOpens.check).not.toHaveBeenCalled();
    tauri.tauriVaultPathExists.mockResolvedValue(true);
  });

  it('has Git read again when the folder is back, though not one document changed', async () => {
    const hook = await openVault();
    const look = renderHook(() => useGitLook());
    tauri.tauriVaultPathExists.mockResolvedValue(false);
    await act(async () => void (await vi.advanceTimersByTimeAsync(6_000)));
    const whileGone = look.result.current;
    tauri.tauriVaultPathExists.mockResolvedValue(true);
    await act(async () => void (await vi.advanceTimersByTimeAsync(6_000)));
    expect(hook.result.current.folderGone).toBe(false);
    expect(look.result.current).toBeGreaterThan(whileGone);
  });

  it('notices on its own check a folder whose going no watcher told', async () => {
    const hook = await openVault();
    tauri.tauriVaultPathExists.mockResolvedValue(false);
    await idleMinutes(1);
    expect(hook.result.current.folderGone).toBe(true);
  });
});
