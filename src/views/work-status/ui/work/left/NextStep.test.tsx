import { act, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, expect, it, vi } from 'vitest';

import type { AgentStanding } from '@/shared/contract/task-asks';
import { startedTask } from '@/shared/lib/started-work/started-work.fixture';
import { ANSWER_GUARD_MS } from '@/widgets/work-monitor/ui/ask/use-answer-guard';

import en from '../../../../../../messages/en.json';
import type { Left, LeftTree } from '../../../model/work/left-to-do';
import { NextStep, sawStandings, type NextStepProps } from './NextStep';

const post = vi.hoisted(() => vi.fn());
vi.mock('@/features/talk-box', async (original) => ({ ...(await original<object>()), talkBoxes: { post } }));
const parts = vi.hoisted(() => ({ ended: false }));
vi.mock('@/widgets/work-monitor', async (original) => ({ ...(await original<object>()), agentTerminalOf: () => ({ id: 'terminal' }), hasEnded: () => parts.ended }));

let nowMs = 0;
let id = 0;
beforeEach(() => {
  post.mockReset().mockResolvedValue({ kind: 'entered' });
  parts.ended = false;
  nowMs = Date.now();
  id += 1;
});

const tree = (left: Left, readAtMs = 0): LeftTree => ({ id: 'w', name: 'cart', isBranch: true, path: '/w', left, read: { readAtMs, committedCount: 2 } as LeftTree['read'] });
const onContinue = vi.fn(async () => 'terminal' as string | null);
const element = (patch: Partial<NextStepProps>) => (
  <IntlProvider locale="en" messages={en}>
    <NextStep task={{ ...startedTask, id: `task-${id}`, canContinue: true }} tree={tree({ is: 'uncommitted', count: 1 })} base="main" isAtRest isElsewhere={false} onContinue={onContinue} nowMs={nowMs} {...patch} />
  </IntlProvider>
);
const click = (testId: string) => act(async () => void fireEvent.click(screen.getByTestId(testId)));

it('has the agent commit with one press, and tells the next step once its turn ended', async () => {
  const { rerender } = render(element({}));
  expect(screen.getByRole('heading')).toHaveTextContent('1 file isn’t committed');
  await click('work-left-do');
  expect(post.mock.calls[0]).toEqual([`task-${id}`, { terminal: 'terminal', id: expect.any(String), text: 'Commit the changes in branch cart', limit: 'follows' }]);
  rerender(element({ isAtRest: false }));
  expect(screen.getByTestId('work-left-sent')).toHaveTextContent('Asked to commit');
  const endedAt = nowMs + 5_000;
  act(() => sawStandings({ terminal: { task: `task-${id}`, turnEndedAt: new Date(endedAt).toISOString() } as AgentStanding }));
  const next = { nowMs: endedAt + 500, tree: tree({ is: 'here', count: 1 }, endedAt + 100) };
  rerender(element(next));
  expect(screen.getByTestId('work-left-do')).toHaveTextContent('Ask the agent to push');
  rerender(element({ ...next, isAtRest: false }));
  expect(screen.queryByTestId('work-left-sent'), 'another turn has nothing to do with it').toBeNull();
});

it('asks once more before a merge, and takes the second press only once it could be read', async () => {
  vi.useFakeTimers({ toFake: ['performance'] });
  render(element({ tree: tree({ is: 'pushed', count: 1 }) }));
  await click('work-left-do');
  expect(screen.getByRole('heading')).toHaveTextContent('Merge into main?');
  expect(screen.getByTestId('work-left')).toHaveTextContent('1 commit and 2 files go in');
  await click('work-left-confirm');
  expect(post, 'the second half of a double press').not.toHaveBeenCalled();
  vi.advanceTimersByTime(ANSWER_GUARD_MS + 1);
  await click('work-left-confirm');
  expect(post.mock.calls[0]![1]).toMatchObject({ text: 'Merge branch cart into main' });
  vi.useRealTimers();
});

it('says why nothing was sent and is ready again, with the words where only the terminal helps', async () => {
  post.mockResolvedValue({ kind: 'refused', code: 'talk-send-agent-asks' });
  render(element({}));
  await click('work-left-do');
  expect(screen.getByRole('alert')).toHaveTextContent(/Not sent/);
  expect(screen.queryByTestId('work-left-words')).toBeNull();
  post.mockResolvedValue({ kind: 'refused', code: 'talk-send-line-not-found' });
  await click('work-left-do');
  expect(screen.getByTestId('work-left-words')).toBeVisible();
});

it('goes on with an ended conversation, and offers the words alone where nothing can be sent', async () => {
  parts.ended = true;
  const { rerender } = render(element({}));
  await click('work-left-do');
  expect(onContinue).toHaveBeenCalledWith('Commit the changes in branch cart');
  expect(post).not.toHaveBeenCalled();
  id += 1;
  rerender(element({ isElsewhere: true }));
  expect(screen.queryByTestId('work-left-do')).toBeNull();
  expect(screen.getByTestId('work-left-words')).toHaveTextContent('Commit the changes in branch cart');
});
