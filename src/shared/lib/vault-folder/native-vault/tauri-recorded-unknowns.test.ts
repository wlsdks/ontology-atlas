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

import { nativeRecordedUnknowns } from './tauri-recorded-unknowns';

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

  it('answers null without the installed app', async () => {
    await expect(nativeRecordedUnknowns('/vault')).resolves.toBeNull();
    expect(tauriApiMock.invoke).not.toHaveBeenCalled();
  });
});
