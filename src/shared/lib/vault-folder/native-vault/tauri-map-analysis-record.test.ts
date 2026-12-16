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

import { nativeMapAnalysisRecord } from './tauri-map-analysis-record';

afterEach(() => resetTauriApiMock(tauriApiMock));

describe('nativeMapAnalysisRecord', () => {
  it('asks for the record by the root path alone and returns its answer', async () => {
    const answer = { kind: 'unreadable' };
    const calls = installInvokeCalls(tauriApiMock, ({ command }) => {
      if (command === 'read_map_analysis_record') return answer;
      throw new Error(`unexpected command: ${command}`);
    });
    await expect(nativeMapAnalysisRecord('/vault')).resolves.toEqual(answer);
    expect(calls).toEqual([{ command: 'read_map_analysis_record', args: { rootPath: '/vault' } }]);
  });

  it('answers null without the installed app', async () => {
    await expect(nativeMapAnalysisRecord('/vault')).resolves.toBeNull();
    expect(tauriApiMock.invoke).not.toHaveBeenCalled();
  });
});
