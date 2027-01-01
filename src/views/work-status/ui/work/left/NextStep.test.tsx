import { act, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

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
  vi.useFakeTimers({ toFake: ['performance'] });
  post.mockReset().mockResolvedValue({ kind: 'entered' });
  parts.ended = false;
  nowMs = Date.now();
  id += 1;
});

afterEach(() => void vi.useRealTimers());

const tree = (left: Left, readAtMs = 0): LeftTree => ({ id: 'w', name: 'cart', isBranch: true, path: '/w', left, isMerged: false, read: { readAtMs, committedCount: 2 } as LeftTree['read'] });
const onContinue = vi.fn(async () => 'terminal' as string | null);
const element = (patch: Partial<NextStepProps>) => (
  <IntlProvider locale="en" messages={en}>
    <NextStep task={{ ...startedTask, id: `task-${id}`, canContinue: true }} tree={tree({ is: 'uncommitted', count: 1 })} base="main" isAtRest isAsked={false} isElsewhere={false} onContinue={onContinue} isNext nowMs={nowMs} {...patch} />
  </IntlProvider>
);
const clickAtOnce = (testId: string) => act(async () => void fireEvent.click(screen.getByTestId(testId)));
const click = (testId: string) => {
  vi.advanceTimersByTime(ANSWER_GUARD_MS + 1);
  return clickAtOnce(testId);
};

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
  render(element({ tree: tree({ is: 'pushed', count: 1 }) }));
  await click('work-left-do');
  expect(screen.getByRole('heading')).toHaveTextContent('Merge into main?');
  expect(screen.getByTestId('work-left')).toHaveTextContent('1 commit and 2 files go in');
  await clickAtOnce('work-left-confirm');
  expect(post, 'the second half of a double press').not.toHaveBeenCalled();
  await click('work-left-confirm');
  expect(post.mock.calls[0]![1]).toMatchObject({ text: 'Merge branch cart into main' });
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

it('says that the agent waits for an answer, that Git is looked at, and that the same is still left', async () => {
  const push = tree({ is: 'here', count: 1 });
  const { rerender } = render(element({ tree: push }));
  await clickAtOnce('work-left-do');
  expect(post, 'a click meant for what stood there before').not.toHaveBeenCalled();
  await click('work-left-do');
  rerender(element({ tree: push, isAtRest: false, isAsked: true }));
  expect(screen.getByTestId('work-left-sent')).toHaveTextContent('once you answer its question');
  const endedAt = nowMs + 5_000;
  act(() => sawStandings({ terminal: { task: `task-${id}`, turnEndedAt: new Date(endedAt).toISOString() } as AgentStanding }));
  rerender(element({ tree: push, nowMs: endedAt + 500 }));
  expect(screen.getByTestId('work-left-sent')).toHaveTextContent('Checking how far its commits got');
  const looked = { nowMs: endedAt + 900 };
  rerender(element({ ...looked, tree: tree({ is: 'here', count: 1 }, endedAt + 800) }));
  expect(screen.getByRole('alert')).toHaveTextContent('nothing is pushed yet');
  expect(screen.getByTestId('work-left-do')).toHaveTextContent('Ask the agent to push again');
  rerender(element({ ...looked, tree: tree({ is: 'here', count: 2 }, endedAt + 800) }));
  expect(screen.queryByRole('alert')).toBeNull();
});

it('offers nothing while the message of the start still waits, which Continue would send too', () => {
  render(element({ task: { ...startedTask, id: 'held', holdsMessage: true } }));
  expect(screen.queryByTestId('work-left')).toBeNull();
});

it('stands as a row by the message box while its card is folded: the merge asks in it, and work it asked for is told above', async () => {
  const { rerender, container } = render(element({ form: 'row', tree: tree({ is: 'pushed', count: 2 }) }));
  await click('work-left-do');
  expect(screen.getByRole('heading')).toHaveTextContent('Merge into main?');
  expect(screen.getByTestId('work-left')).toHaveTextContent('2 commits and 2 files go in. Other tasks use main too');
  await click('work-left-confirm');
  expect(post).toHaveBeenCalledTimes(1);
  rerender(element({ form: 'row', tree: tree({ is: 'pushed', count: 2 }), isAtRest: false }));
  expect(container).toBeEmptyDOMElement();
});

it('says in the row what is left also where nothing can be sent', () => {
  render(element({ form: 'row', isElsewhere: true }));
  expect(screen.getByRole('heading')).toHaveTextContent('1 file isn’t committed');
  expect(screen.queryByRole('button')).toBeNull();
});
