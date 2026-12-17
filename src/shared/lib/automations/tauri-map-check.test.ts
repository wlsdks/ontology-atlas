import { afterEach, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ available: false, invoke: vi.fn() }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', () => ({
  getTauriInvoke: () => (native.available ? native.invoke : null),
}));
import { type MapCheckResult, mapCheckMayStart, runMapCheck, stopMapCheck } from './tauri-map-check';

afterEach(() => {
  native.available = false;
  native.invoke.mockReset();
});

it('never starts a check in a browser and never claims one ran', async () => {
  await expect(runMapCheck('/vault', 'run-1')).rejects.toThrow('no-app-runtime');
  await stopMapCheck('run-1');
  expect(await mapCheckMayStart({ overdue: true })).toBe(false);
  expect(native.invoke).not.toHaveBeenCalled();
});

it('names the folder and the run to the app and hands its answers back as they are', async () => {
  native.available = true;
  const result: MapCheckResult = {
    outcome: 'checked', branch: 'main', concepts: 2, compared: 1, notDated: 1, leftOut: ['elements/ledger'], hasCode: true,
    partlyListed: false, findings: [], totalFindings: 0, wallMs: 1, cpuMs: 1,
  };
  native.invoke.mockResolvedValueOnce(result);
  expect(await runMapCheck('/vault', 'run-1')).toBe(result);
  expect(native.invoke).toHaveBeenLastCalledWith('run_map_check', { rootPath: '/vault', runId: 'run-1' });
  native.invoke.mockResolvedValueOnce(null);
  await stopMapCheck('run-1');
  expect(native.invoke).toHaveBeenLastCalledWith('stop_map_check', { runId: 'run-1' });
  native.invoke.mockResolvedValueOnce(true);
  expect(await mapCheckMayStart({ overdue: true })).toBe(true);
  expect(native.invoke).toHaveBeenLastCalledWith('map_check_may_start', { overdue: true });
});

it('passes a coded refusal on', async () => {
  native.available = true;
  native.invoke.mockRejectedValueOnce('map-check-git-failed: fatal: bad object');
  await expect(runMapCheck('/vault', 'run-1')).rejects.toBe('map-check-git-failed: fatal: bad object');
});
