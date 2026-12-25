import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { noPageSchedules } from '@/shared/lib/navigation/page-schedules';

const invoke = vi.fn<(command: string, args?: Record<string, unknown>) => Promise<unknown>>();
vi.mock('@/shared/lib/desktop-shell/native-invoke', () => ({ nativeInvoke: () => invoke }));

const said = () => invoke.mock.calls.map(([, args]) => args);

beforeEach(() => {
  vi.resetModules();
  invoke.mockReset().mockResolvedValue(null);
});
afterEach(noPageSchedules);

it('says nothing while the page holds nothing and has no schedule', async () => {
  const { tellQuitAsks } = await import('./tauri-quit');
  await tellQuitAsks(() => false);
  expect(invoke).not.toHaveBeenCalled();
});

it('says once when a schedule starts, ends and is due next', async () => {
  const { tellQuitAsks } = await import('./tauri-quit');
  const { setPageSchedules: set } = await import('@/shared/lib/navigation/page-schedules');
  const tell = () => tellQuitAsks(() => false);
  set({ runs: true, nextAt: 5 });
  await tell();
  await tell();
  set({ runs: false, nextAt: 9 });
  await tell();
  expect(said()).toEqual([
    { held: false, runsSchedule: true, nextScheduleAt: 5 },
    { held: false, runsSchedule: false, nextScheduleAt: 9 },
  ]);
});

it('says the newest once the message under way has arrived', async () => {
  const { tellQuitAsks } = await import('./tauri-quit');
  let held = true;
  let arrive = () => {};
  invoke.mockImplementationOnce(() => new Promise((resolve) => { arrive = () => resolve(null); }));
  const first = tellQuitAsks(() => held);
  held = false;
  await tellQuitAsks(() => held);
  arrive();
  await first;
  expect(said().map((args) => args?.held)).toEqual([true, false]);
});
