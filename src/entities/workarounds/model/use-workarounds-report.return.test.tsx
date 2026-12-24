import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

import type { WorkaroundProgress, WorkaroundReport } from '@/shared/lib/workarounds';

const count = vi.hoisted(() => ({ asked: 0, finish: (_: unknown) => {}, tell: (_: unknown) => {} }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true }));
vi.mock('@/shared/lib/workarounds', () => ({
  readWorkarounds: (_root: string, tell: (progress: WorkaroundProgress) => void) => {
    count.asked += 1;
    count.tell = tell as (_: unknown) => void;
    return new Promise((resolve) => { count.finish = resolve; });
  },
}));

let useWorkaroundsReport: typeof import('./use-workarounds-report').useWorkaroundsReport;
beforeEach(async () => {
  // The module keeps the last count, so each test starts with a module that has counted nothing.
  vi.resetModules();
  count.asked = 0;
  ({ useWorkaroundsReport } = await import('./use-workarounds-report'));
});

const report = (total: number) => ({ status: 'ready', total, places: [], weeks: [{ weekStart: '2026-12-21', commit: 'c', total, byPlace: {} }], head: 'c' }) as unknown as WorkaroundReport;

it('shows the last count at once on a return, and draws again only for another one', async () => {
  let drawn = 0;
  const open = (root: string) => renderHook(() => { drawn += 1; return useWorkaroundsReport(root); });
  const first = open('/shop');
  expect(first.result.current.report).toBeNull();
  await act(async () => count.finish(report(3)));
  first.unmount();

  const back = open('/shop');
  expect(back.result.current.report?.total).toBe(3);
  drawn = 0;
  act(() => count.tell({ kind: 'week', index: 1, week: report(3).weeks[0] }));
  await act(async () => count.finish(report(3)));
  expect(drawn).toBe(0);
  act(() => back.result.current.recount());
  act(() => count.tell({ kind: 'now', report: { ...report(5), weeks: [] } }));
  expect(back.result.current.report?.total).toBe(5);
  expect(back.result.current.progress).not.toBeNull();
  await act(async () => count.finish(report(5)));
  expect(back.result.current.progress).toBeNull();
  expect(count.asked).toBe(3);
  back.unmount();
  expect(open('/other').result.current.report).toBeNull();
});

it('shows a folder counted before at once when it is chosen again', async () => {
  const hook = renderHook(({ root }) => useWorkaroundsReport(root), { initialProps: { root: '/a' } });
  await act(async () => count.finish(report(3)));
  hook.rerender({ root: '/b' });
  act(() => count.tell({ kind: 'now', report: report(8) }));
  hook.rerender({ root: '/a' });
  expect(hook.result.current.report?.total).toBe(3);
});
