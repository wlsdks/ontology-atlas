import { afterEach, describe, expect, it, vi } from 'vitest';

import { installInvoke as installInvokeCalls, resetTauriApiMock } from '../../../../../tests/helpers/tauri-invoke-calls';

const tauriApiMock = vi.hoisted(() => ({
  runtimeAvailable: false,
  invoke: vi.fn(),
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: tauriApiMock.invoke,
  isTauri: () => tauriApiMock.runtimeAvailable,
}));

import { nativeRecordedUnknownCounts, nativeRecordedUnknowns } from './tauri-recorded-unknowns';

afterEach(() => resetTauriApiMock(tauriApiMock));

describe('nativeRecordedUnknowns', () => {
  it('asks the folder reader by its root path and returns its answer', async () => {
    const answer = {
      rows: [{ slug: 'capabilities/sync', line: 12, statement: 'Not run.', state: 'unread', paths: [] }],
      documentsRead: 3,
      documentsUnreadable: 1,
    };
    const calls = installInvokeCalls(tauriApiMock, ({ command }) => {
      if (command === 'recorded_unknowns') return answer;
      throw new Error(`unexpected command: ${command}`);
    });
    await expect(nativeRecordedUnknowns('/vault')).resolves.toEqual(answer);
    expect(calls).toEqual([{ command: 'recorded_unknowns', args: { rootPath: '/vault' } }]);
  });

  it('asks for the counts alone by the same root path', async () => {
    const counts = { unread: 4, needsRun: 1, forYou: 2, documentsRead: 3, documentsUnreadable: 0 };
    const calls = installInvokeCalls(tauriApiMock, ({ command }) => {
      if (command === 'recorded_unknown_counts') return counts;
      throw new Error(`unexpected command: ${command}`);
    });
    await expect(nativeRecordedUnknownCounts('/vault')).resolves.toEqual(counts);
    expect(calls).toEqual([{ command: 'recorded_unknown_counts', args: { rootPath: '/vault' } }]);
  });

  it('answers null without the installed app', async () => {
    await expect(nativeRecordedUnknowns('/vault')).resolves.toBeNull();
    await expect(nativeRecordedUnknownCounts('/vault')).resolves.toBeNull();
    expect(tauriApiMock.invoke).not.toHaveBeenCalled();
  });
});
