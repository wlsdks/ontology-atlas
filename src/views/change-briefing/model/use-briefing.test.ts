import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { ChangeBriefing } from '@/shared/lib/git/tauri-change-briefing';

const reads = vi.hoisted(() => ({ pending: new Map<number, (value: unknown) => void>() }));
vi.mock('@/shared/lib/git/tauri-change-briefing', () => ({
  gitChangeBriefing: vi.fn((_root: string, _project: string, start: number) => new Promise(resolve => reads.pending.set(start, resolve))),
  gitSourceBriefing: vi.fn(),
}));

import { useBriefing } from './use-briefing';

const period = (startEpoch: number) => ({ startEpoch, endEpoch: startEpoch + 86_400 }) as never;
const briefing = (commits: number) => ({ status: 'measured', commits: Array.from({ length: commits }) }) as unknown as ChangeBriefing;

it('keeps the period shown when the read of a period left earlier answers late', async () => {
  const view = renderHook(({ range }) => useBriefing('/repo', 'project', range, null), { initialProps: { range: period(100) } });
  view.rerender({ range: period(200) });
  await act(async () => { reads.pending.get(200)!(briefing(0)); });
  expect(view.result.current.data?.commits).toHaveLength(0);

  await act(async () => { reads.pending.get(100)!(briefing(33)); });
  expect(view.result.current.data?.commits).toHaveLength(0);
  expect(view.result.current.loading).toBe(false);
});
