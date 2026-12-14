import { afterEach, describe, expect, it, vi } from 'vitest';

const tauriApiMock = vi.hoisted(() => ({
  runtimeAvailable: false,
  invoke: vi.fn(),
  listen: vi.fn(),
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: tauriApiMock.invoke,
  isTauri: () => tauriApiMock.runtimeAvailable,
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen: tauriApiMock.listen,
}));

import {
  checkHarnessImproveNow,
  chooseHarnessImproveMemoryFolder,
  deleteHarnessImproveHistory,
  dismissHarnessImprove,
  harnessImproveMeasured,
  harnessImproveWriteError,
  keepHarnessImprove,
  markHarnessImproveNoticeShown,
  readHarnessImproveSettings,
  readHarnessImproveState,
  restoreHarnessImprove,
  setHarnessImproveEnabled,
  setHarnessImproveInterval,
  setHarnessImproveRetention,
  subscribeHarnessImproveChanged,
  undoHarnessImprove,
  type HarnessImproveState,
} from './tauri-harness-improve';

afterEach(() => {
  tauriApiMock.runtimeAvailable = false;
  tauriApiMock.invoke.mockReset();
  tauriApiMock.listen.mockReset();
});

describe('Harness Improve bridge', () => {
  it('sends each command under its Rust name with camelCase arguments', async () => {
    tauriApiMock.runtimeAvailable = true;
    tauriApiMock.invoke.mockResolvedValue(undefined);

    await readHarnessImproveState('/repo');
    await markHarnessImproveNoticeShown('/repo');
    await checkHarnessImproveNow('/repo');
    await keepHarnessImprove('/repo', 'longCall', 'ko');
    await undoHarnessImprove('/repo', 'k1');
    await dismissHarnessImprove('/repo', 'bigOutput', 'notNow');
    await restoreHarnessImprove('/repo', 'bigOutput');
    await chooseHarnessImproveMemoryFolder('/repo', 'f1');
    await readHarnessImproveSettings();
    await setHarnessImproveEnabled(false);
    await setHarnessImproveRetention('d30');
    await setHarnessImproveInterval('h3');
    await deleteHarnessImproveHistory();

    expect(tauriApiMock.invoke.mock.calls).toEqual([
      ['harness_improve_state', { repoRoot: '/repo' }],
      ['harness_improve_notice_shown', { repoRoot: '/repo' }],
      ['harness_improve_check_now', { repoRoot: '/repo' }],
      ['harness_improve_keep', { repoRoot: '/repo', kind: 'longCall', locale: 'ko' }],
      ['harness_improve_undo', { repoRoot: '/repo', keepId: 'k1' }],
      ['harness_improve_dismiss', { repoRoot: '/repo', kind: 'bigOutput', mode: 'notNow' }],
      ['harness_improve_restore', { repoRoot: '/repo', kind: 'bigOutput' }],
      ['harness_improve_choose_memory_folder', { repoRoot: '/repo', folderId: 'f1' }],
      ['harness_improve_settings'],
      ['harness_improve_set_enabled', { enabled: false }],
      ['harness_improve_set_retention', { retention: 'd30' }],
      ['harness_improve_set_interval', { interval: 'h3' }],
      ['harness_improve_delete_history'],
    ]);
  });

  it('throws the coded bridge failure on the web and subscribes to nothing', async () => {
    await expect(readHarnessImproveState('/repo')).rejects.toMatchObject({
      code: 'harness-bridge-unavailable',
    });
    const stop = subscribeHarnessImproveChanged(() => undefined);
    stop();
    expect(tauriApiMock.invoke).not.toHaveBeenCalled();
    expect(tauriApiMock.listen).not.toHaveBeenCalled();
  });

  it('listens on harness-improve-changed and stops a listener that resolves after unsubscribe', async () => {
    tauriApiMock.runtimeAvailable = true;
    const unlisten = vi.fn();
    let deliver: ((event: { payload: { repoKey: string } }) => void) | null = null;
    tauriApiMock.listen.mockImplementation((_name: string, handler: typeof deliver) => {
      deliver = handler;
      return Promise.resolve(unlisten);
    });
    const seen: string[] = [];

    const stop = subscribeHarnessImproveChanged((event) => seen.push(event.repoKey));
    expect(tauriApiMock.listen).toHaveBeenCalledWith('harness-improve-changed', expect.any(Function));
    deliver!({ payload: { repoKey: 'ab12' } });
    stop();
    await Promise.resolve();
    await Promise.resolve();
    deliver!({ payload: { repoKey: 'late' } });

    expect(seen).toEqual(['ab12']);
    expect(unlisten).toHaveBeenCalledTimes(1);
  });

  it('narrows only the write refusals Rust names', () => {
    expect(harnessImproveWriteError('noteEdited')).toBe('noteEdited');
    expect(harnessImproveWriteError('harness-source-missing')).toBeNull();
    expect(harnessImproveWriteError(new Error('changedSince'))).toBeNull();
  });
});

describe('harnessImproveMeasured', () => {
  const state = (measured: unknown) => ({ measured }) as unknown as HarnessImproveState;

  it('reads each kind measured by kind', () => {
    const measured = harnessImproveMeasured(
      state([
        { kind: 'wideSubagent', share: 0.5, unit: 'tokens' },
        { kind: 'longCall', share: 0, unit: 'minutes' },
      ]),
    );
    expect(measured?.get('wideSubagent')).toEqual({ kind: 'wideSubagent', share: 0.5, unit: 'tokens' });
    expect(measured?.get('longCall')?.share).toBe(0);
  });

  it('is null when the state carries no shares, as a store from before them does', () => {
    expect(harnessImproveMeasured(state(undefined))).toBeNull();
    expect(harnessImproveMeasured(state([]))).toBeNull();
  });

  it('leaves out an unknown kind, an unknown unit and a share that is not a finite fraction', () => {
    const measured = harnessImproveMeasured(
      state([
        { kind: 'retired', share: 0.1, unit: 'tokens' },
        { kind: 'overlap', share: Number.NaN, unit: 'minutes' },
        { kind: 'bigOutput', share: -0.1, unit: 'tokens' },
        { kind: 'waitTurns', share: 0.1, unit: 'hours' },
        { kind: 'longSession', share: 0.01, unit: 'tokens' },
      ]),
    );
    expect([...(measured?.keys() ?? [])]).toEqual(['longSession']);
  });
});
