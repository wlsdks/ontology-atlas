import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { startedTask } from '@/shared/lib/started-work/started-work.fixture';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';

import en from '../../../../../../messages/en.json';
import { useStartWorktree } from './use-start-worktree';

const { toast, desk, asks } = vi.hoisted(() => ({
  toast: { show: vi.fn() },
  desk: { state: {} as Record<string, unknown>, made: null as string | null, focus: vi.fn() },
  asks: { read: { standings: {} as Record<string, unknown>, asks: [] as { task: string }[] } },
}));
vi.mock('@/shared/ui/toast/toast', () => ({ useToast: () => toast }));
vi.mock('../desk', () => ({ workDesk: { read: () => desk.state, startBox: async () => desk.made, terminal: () => ({ focus: desk.focus }) } }));
vi.mock('@/widgets/work-monitor/model/ask/page-asks', () => ({ pageAsks: { subscribe: () => () => undefined, read: () => asks.read } }));

const words = en.workStatus.startWork.notice;
const said = () => toast.show.mock.calls.map(([text]) => text as string);
const of = (message: string, branch = startedTask.branch) => message.replace('{branch}', branch);

beforeEach(() => {
  vi.useFakeTimers();
  toast.show.mockClear();
  desk.focus.mockClear();
  asks.read = { standings: {}, asks: [] };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** One press on a box, with the task it becomes, or none. */
async function start(task: StartedTask | null, { isInSight = false, isWatched = false, text = 'Fix the login' } = {}) {
  desk.made = task?.id ?? null;
  desk.state = { tasks: task ? [task] : [], boxes: { box: { text } }, isPlaced: isInSight, open: isInSight ? task?.id : null };
  const { result } = renderHook(() => useStartWorktree(vi.fn()), { wrapper: ({ children }: { children: ReactNode }) => <IntlProvider locale="en" messages={en}>{children}</IntlProvider> });
  await act(() => result.current({ boxKey: 'box', place: '/code/shop', branch: 'fix-login', isWatched: () => isWatched }));
}
const waitUnheard = () => act(() => vi.advanceTimersByTimeAsync(12_000));

it('tells whoever went elsewhere that it is made, and types on for whoever is there', async () => {
  await start(startedTask);
  expect(said()).toEqual([of(words.made)]);
  toast.show.mockClear();
  await start(startedTask, { isInSight: true });
  expect(said()).toEqual([]);
  expect(desk.focus).toHaveBeenCalledOnce();
});

it('tells of a start that came to nothing only where no form stands to say it', async () => {
  await start(null, { isWatched: true });
  expect(said()).toEqual([]);
  await start(null);
  expect(said()).toEqual([of(words.failed, 'fix-login')]);
});

it('says once that an agent nobody heard of most likely waits to be trusted', async () => {
  await start(startedTask);
  await waitUnheard();
  expect(said()).toEqual([of(words.made), of(words.trust)]);
});

it('says nothing of trust of an agent that was heard, that got no request, or that was never asked for', async () => {
  asks.read = { standings: { [startedTask.terminals[0]!.id]: {} }, asks: [] };
  await start(startedTask);
  await waitUnheard();
  asks.read = { standings: {}, asks: [] };
  await start(startedTask, { text: ' ' });
  await waitUnheard();
  await start({ ...startedTask, isWithoutAgent: true });
  await waitUnheard();
  expect(said()).toEqual([of(words.made), of(words.made), of(words.made)]);
});
