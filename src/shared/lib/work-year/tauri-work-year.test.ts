import { afterEach, expect, it, vi } from 'vitest';

const runtime = vi.hoisted(() => ({ invoke: vi.fn(async () => ({})) }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: runtime.invoke }));

import { readWorkYear } from './tauri-work-year';

afterEach(() => vi.restoreAllMocks());

it('tells Rust the clock of the reader, so a commit at night falls on their day', async () => {
  vi.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(-540);
  await readWorkYear('/project/atlas');
  expect(runtime.invoke).toHaveBeenCalledWith('agent_work_year', {
    vaultPath: '/project/atlas',
    zone: [{ fromMinute: Date.UTC(1999, 11, 1) / 60_000, minutesEast: 540 }],
  });
});
