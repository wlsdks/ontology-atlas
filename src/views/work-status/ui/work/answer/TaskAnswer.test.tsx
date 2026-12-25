import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { GivenAnswer, TaskAsk, TaskAsksItem, TaskAsksSnapshot } from '@/shared/contract/task-asks';
import type { OpenTerminal } from '@/widgets/terminal';

import en from '../../../../../../messages/en.json';
import type { Sending } from '../../../model/work/task-asks';
import { ANSWER_GUARD_MS } from '../../ask/use-answer-guard';
import { TaskAnswer, useTaskAnswer } from './TaskAnswer';

const rust = vi.hoisted(() => ({
  reader: null as null | { onSnapshot: (snapshot: TaskAsksSnapshot) => void; onItem: (item: TaskAsksItem) => void },
  send: null as unknown as (ask: string, answer: GivenAnswer) => Promise<Sending>,
}));
vi.mock('./page-asks', async () => {
  const { createTaskAsks } = await import('../../../model/work/task-asks');
  return { pageAsks: createTaskAsks({ read: (reader) => ((rust.reader = reader), () => {}), send: (ask, answer) => rust.send(ask, answer) }) };
});

const focus = vi.fn();
const terminal = { grid: () => ({ rowHeight: 18, rows: 40, cursorRow: 5 }), onGrid: () => () => {}, focus } as unknown as OpenTerminal;
const send = vi.fn<(ask: string, answer: GivenAnswer) => Promise<Sending>>();

const command = (id: string, given = 'ls'): TaskAsk => ({ id, task: 'task', terminal: 't', askedAt: '2026-12-25T10:00:00.000Z', elsewhere: null, what: { kind: 'command', command: given, description: null, inBackground: false, limitMs: null, others: [] } });

function Stage({ goesOn = false, isFileOpen = false }: { goesOn?: boolean; isFileOpen?: boolean }) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const view = useTaskAnswer({ task: 'task', goesOn, readAtMs: Date.parse('2026-12-25T10:01:00.000Z'), isFileOpen });
  return <TaskAnswer view={view} terminal={terminal} titleRef={titleRef} />;
}
const show = (props: Parameters<typeof Stage>[0] = {}) => render(<IntlProvider locale="en" messages={en}><Stage {...props} /></IntlProvider>);
const asked = (...asks: TaskAsk[]) => act(() => rust.reader!.onSnapshot({ asks }));
const went = (id: string) => act(() => rust.reader!.onItem({ kind: 'went', id }));
/** A press by a hand, once the buttons have stood long enough to be read. */
const press = async (testId: string) => {
  await act(() => vi.advanceTimersByTimeAsync(ANSWER_GUARD_MS + 1));
  const button = screen.getByTestId(testId);
  fireEvent.pointerDown(button);
  await act(async () => void fireEvent.click(button));
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] });
  send.mockReset().mockResolvedValue('done');
  rust.send = send;
  focus.mockReset();
});
afterEach(async () => {
  // The page has one list, so each test leaves it empty.
  if (rust.reader) asked();
  await act(() => vi.advanceTimersByTimeAsync(5_000));
  const { pageAsks } = await import('./page-asks');
  act(() => pageAsks.dismiss('task'));
  cleanup();
  vi.useRealTimers();
});

it('takes no press in its first moments, and then sends one answer to the request it shows', async () => {
  show();
  asked(command('one', 'rm -rf build && ls'));
  expect(screen.getByTestId('work-ask-text')).toHaveTextContent('rm -rf build && ls');
  fireEvent.click(screen.getByTestId('work-ask-allow'));
  expect(send).not.toHaveBeenCalled();
  await press('work-ask-allow');
  expect(send.mock.calls).toEqual([['one', { kind: 'allow-once' }]]);
  expect(screen.getByTestId('work-ask-said')).toHaveTextContent('Allowed once');
  await act(() => vi.advanceTimersByTimeAsync(2_001));
  expect(screen.queryByTestId('work-ask')).toBeNull();
});

it('starts the first moments again for the next request, so a second press answers nothing', async () => {
  show();
  asked(command('one'), command('two'));
  await press('work-ask-allow');
  fireEvent.pointerDown(screen.getByTestId('work-ask-allow'));
  fireEvent.click(screen.getByTestId('work-ask-allow'));
  expect(send).toHaveBeenCalledTimes(1);
  await press('work-ask-deny');
  expect(send.mock.calls[1]).toEqual(['two', { kind: 'refuse', reason: '' }]);
});

it('sends written words with a refusal alone, and never drops them for an Allow', async () => {
  show();
  asked(command('one'));
  const field = screen.getByTestId('work-ask-reason');
  fireEvent.change(field, { target: { value: '다른 파일을 써 주세요' } });
  await press('work-ask-allow');
  expect(send).not.toHaveBeenCalled();
  expect(screen.getByTestId('work-ask-words-wait')).toBeVisible();
  // Enter that ends a syllable is not for the card.
  fireEvent.keyDown(field, { key: 'Enter', keyCode: 229 });
  expect(send).not.toHaveBeenCalled();
  await act(async () => void fireEvent.keyDown(field, { key: 'Enter' }));
  expect(send.mock.calls).toEqual([['one', { kind: 'refuse', reason: '다른 파일을 써 주세요' }]]);
});

it('keeps the words of somebody whose request went on in the terminal, and says that nothing was sent', async () => {
  show();
  asked(command('one'));
  screen.getByTestId('work-ask-reason').focus();
  fireEvent.change(screen.getByTestId('work-ask-reason'), { target: { value: 'use the other file' } });
  went('one');
  expect(screen.getByTestId('work-ask-late')).toHaveTextContent('Nothing was sent from here');
  expect(screen.getByTestId('work-ask-late')).toContainElement(document.activeElement as HTMLElement);
  expect(screen.getByTestId('work-ask-copy')).toBeVisible();
  await act(() => vi.advanceTimersByTimeAsync(10_000));
  fireEvent.click(screen.getByTestId('work-ask-close'));
  expect(screen.queryByTestId('work-ask')).toBeNull();
  expect(focus).toHaveBeenCalled();
});

it('goes without a word on the page when the person was in the terminal', () => {
  show();
  asked(command('one'));
  went('one');
  expect(screen.queryByTestId('work-ask')).toBeNull();
  expect(screen.getByTestId('work-ask-status')).toHaveTextContent('goes on in the terminal');
  expect(focus).not.toHaveBeenCalled();
});

it('says that an answer did not go through, and takes it again', async () => {
  show();
  asked(command('one'));
  send.mockResolvedValueOnce('failed');
  await press('work-ask-deny');
  expect(screen.getByRole('alert')).toHaveTextContent('was not sent');
  await press('work-ask-deny');
  expect(send).toHaveBeenCalledTimes(2);
  expect(screen.getByTestId('work-ask-said')).toHaveTextContent('Denied');
});

it('shows every field the agent sent, with letters that hide or turn others spelled out', () => {
  show();
  asked({ ...command('one', 'ls \u202Etxt.exe'), elsewhere: '/sample/other', what: { kind: 'command', command: 'ls \u202Etxt.exe', description: 'List', inBackground: true, limitMs: 90_000, others: [{ name: 'dangerouslyDisableSandbox', value: 'true' }] } });
  const card = screen.getByTestId('work-ask');
  for (const shown of ['\\u{202e}txt.exe', 'dangerouslyDisableSandbox', 'true', '“List”', '/sample/other', 'Runs in the background', 'Time limit 2 min']) expect(card).toHaveTextContent(shown);
});

it('sends a choice only once every question has an answer', async () => {
  const option = (label: string) => ({ label, description: '' });
  show();
  asked({ ...command('one'), what: { kind: 'choice', questions: [{ text: 'Which?', takesSeveral: false, options: [option('Red'), option('Blue')] }, { text: 'Sizes?', takesSeveral: true, options: [option('S'), option('L')] }] } });
  fireEvent.click(screen.getByRole('radio', { name: /Blue/ }));
  await press('work-ask-send');
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('checkbox', { name: 'L' }));
  fireEvent.change(screen.getAllByTestId('work-ask-own')[1]!, { target: { value: 'XL' } });
  await press('work-ask-send');
  expect(send.mock.calls).toEqual([['one', { kind: 'choose', picked: [['Blue'], ['L', 'XL']] }]]);
});

it('stands folded over an open file, and leaves once the list of Claude Code says that it went on', () => {
  const { unmount } = show({ isFileOpen: true });
  asked(command('one'));
  expect(screen.getByTestId('work-ask-folded')).toBeVisible();
  unmount();
  show({ goesOn: true });
  expect(screen.queryByTestId('work-ask')).toBeNull();
});
