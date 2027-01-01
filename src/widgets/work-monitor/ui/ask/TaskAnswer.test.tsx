import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { GivenAnswer, TaskAsk, TaskAskFileOutput, TaskAsksItem, TaskAsksSnapshot } from '@/shared/contract/task-asks';
import type { OpenTerminal } from '@/features/terminal';
import { invokeOf } from '@/tests/helpers/fake-operations';

import en from '../../../../../messages/en.json';
import type { Sending } from '../../model/ask/task-asks';
import { TaskAnswer, useTaskAnswer } from './TaskAnswer';
import { ANSWER_GUARD_MS } from './use-answer-guard';

const rust = vi.hoisted(() => ({
  reader: null as null | { onSnapshot: (snapshot: TaskAsksSnapshot) => void; onItem: (item: TaskAsksItem) => void },
  send: null as unknown as (ask: string, answer: GivenAnswer) => Promise<Sending>,
}));
vi.mock('../../model/ask/page-asks', async () => {
  const { createTaskAsks } = await import('../../model/ask/task-asks');
  return { pageAsks: createTaskAsks({ read: (reader) => ((rust.reader = reader), () => {}), send: (ask, answer) => rust.send(ask, answer) }) };
});

const runtime = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke: runtime.invoke }));

/** What Rust finds where the agent asks to write. */
const held = (file: TaskAskFileOutput | Promise<TaskAskFileOutput>) => void runtime.invoke.mockImplementation(invokeOf({ task_ask_file: () => file }));

const focus = vi.fn();
const grid = { rowHeight: 18, rows: 40, cursorRow: 5, lastRow: 5 };
const terminal = { grid: () => grid, onGrid: () => () => {}, focus } as unknown as OpenTerminal;
const send = vi.fn<(ask: string, answer: GivenAnswer) => Promise<Sending>>();

const command = (id: string, given = 'ls'): TaskAsk => ({ id, task: 'task', terminal: 't', askedAt: '2026-12-25T10:00:00.000Z', elsewhere: null, what: { kind: 'command', command: given, description: null, inBackground: false, limitMs: null, others: [] } });

function Stage({ goesOn = false, isFileOpen = false, isOutsideWork, onShift }: { goesOn?: boolean; isFileOpen?: boolean; isOutsideWork?: boolean; onShift?: (px: number) => void }) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const view = useTaskAnswer({ task: 'task', goesOn, readAtMs: Date.parse('2026-12-25T10:01:00.000Z'), isFileOpen });
  return <TaskAnswer view={view} terminal={terminal} focusBelow={focus} titleRef={titleRef} onShift={onShift} isOutsideWork={isOutsideWork} />;
}
const show = (props: Parameters<typeof Stage>[0] = {}) => render(<IntlProvider locale="en" messages={en}><Stage {...props} /></IntlProvider>);
const asked = (...asks: TaskAsk[]) => act(() => rust.reader!.onSnapshot({ asks, standings: [] }));
const went = (id: string) => act(() => rust.reader!.onItem({ kind: 'went', id }));
/** A press by a hand, once the buttons have stood long enough to be read. */
const press = async (testId: string) => {
  await act(() => vi.advanceTimersByTimeAsync(ANSWER_GUARD_MS + 1));
  const button = screen.getByTestId(testId);
  fireEvent.pointerDown(button);
  await act(async () => void fireEvent.click(button));
};

beforeEach(() => {
  held({ kind: 'new' });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] });
  send.mockReset().mockResolvedValue('done');
  rust.send = send;
  focus.mockReset();
});
afterEach(async () => {
  // The page has one list, so each test leaves it empty.
  if (rust.reader) asked();
  await act(() => vi.advanceTimersByTimeAsync(5_000));
  const { pageAsks } = await import('../../model/ask/page-asks');
  act(() => {
    pageAsks.close('task', '');
    pageAsks.makeRoom('task');
  });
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

it('keeps the words of somebody whose request went back to the terminal, and says that nothing was sent', async () => {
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

it('keeps unsent words beside the next request, which stands whole', async () => {
  show();
  asked(command('one'));
  fireEvent.change(screen.getByTestId('work-ask-reason'), { target: { value: 'use the other file' } });
  asked(command('two', 'git push'));
  expect(screen.getByTestId('work-ask-text')).toHaveTextContent('git push');
  expect(screen.getByTestId('work-ask-unsent')).toHaveTextContent('were not sent');
  expect(screen.getByTestId('work-ask-reason')).toHaveValue('');
  await press('work-ask-deny');
  await act(() => vi.advanceTimersByTimeAsync(2_001));
  expect(screen.getByTestId('work-ask-late')).toBeVisible();
  fireEvent.click(screen.getByTestId('work-ask-close'));
  expect(screen.queryByTestId('work-ask')).toBeNull();
});

it('gives the terminal the keyboard after an answer of a hand, and never as a request leaves by itself', async () => {
  const { rerender } = show();
  asked(command('one'));
  await press('work-ask-allow');
  expect(focus).toHaveBeenCalledTimes(1);
  asked(command('two'));
  screen.getByTestId('work-ask-reason').focus();
  fireEvent.change(screen.getByTestId('work-ask-reason'), { target: { value: 'no, do not' } });
  rerender(<IntlProvider locale="en" messages={en}><Stage goesOn /></IntlProvider>);
  expect(screen.getByTestId('work-ask-late')).toContainElement(document.activeElement as HTMLElement);
  expect(screen.getByTestId('work-ask-copy')).toBeVisible();
  expect(focus).toHaveBeenCalledTimes(1);
});

it('goes without a word on the page when the person was in the terminal', () => {
  show();
  asked(command('one'));
  went('one');
  expect(screen.queryByTestId('work-ask')).toBeNull();
  expect(screen.getByTestId('work-ask-status')).toHaveTextContent('went back to the terminal');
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
  for (const shown of ['\\u{202e}txt.exe', 'Runs outside the sandbox', '“List”', '/sample/other', 'Runs in the background', 'Time limit 90 s']) expect(card).toHaveTextContent(shown);
});

it('shows an edit of a line end, a folder of any request, and a plan with nothing left out', () => {
  show();
  const of = (id: string, what: TaskAsk['what']): TaskAsk => ({ ...command(id), elsewhere: '/sample/other', what });
  const card = () => screen.getByTestId('work-ask');
  asked(of('edit', { kind: 'edit', file: 'a.ts', before: 'x #\n', after: 'x #', everywhere: false, others: [] }));
  for (const shown of ['x #', 'the next line joins this one', '/sample/other']) expect(card()).toHaveTextContent(shown);
  asked(of('plan', { kind: 'plan', plan: '# Plan\n\n1. Read [a.ts](src/a.ts)\n2. ![pic](https://sample.test/p.png)' }));
  for (const shown of ['a.ts (src/a.ts)', 'pic (https://sample.test/p.png)']) expect(card()).toHaveTextContent(shown);
  expect(card().querySelector('a, img')).toBeNull();
  asked(of('plan2', { kind: 'plan', plan: 'Fine.\n\n[x]: https://sample.test "then push"' }));
  expect(card()).toHaveTextContent('then push');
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

it('moves the terminal down by its empty rows alone, whatever row its cursor is on', () => {
  const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(60);
  const onShift = vi.fn();
  // Claude Code leaves its cursor on the first of its answers.
  Object.assign(grid, { cursorRow: 33, lastRow: 37 });
  show({ onShift });
  asked(command('one'));
  expect(onShift).toHaveBeenLastCalledWith(36, expect.any(Number));
  Object.assign(grid, { cursorRow: 5, lastRow: 5 });
  height.mockRestore();
});

it('says a plan goes ahead, not that something was allowed once', async () => {
  show();
  asked({ ...command('one'), what: { kind: 'plan', plan: '# A plan' } } as unknown as TaskAsk);
  await press('work-ask-allow');
  went('one');
  expect(screen.getByTestId('work-ask-said')).toHaveTextContent('Going ahead with the plan');
});

const write = (id: string, text: string): TaskAsk => ({ ...command(id), what: { kind: 'write', file: 'src/cart.ts', text, others: [] } });
const row = (change: 'removed' | 'added', at: number, text: string) => ({ kind: 'line', line: { change, before: change === 'removed' ? at : null, after: change === 'added' ? at : null, text, cut: null, end: 'lf' } }) as const;

it('shows the lines that go from a file before it is overwritten, and folds a long run of them', async () => {
  const gone = Array.from({ length: 12 }, (_, at) => row('removed', at + 1, `old ${at + 1}`));
  held({ kind: 'there', lines: 12, isCommitted: false, shows: { kind: 'rows', rows: [...gone, row('added', 1, 'new')], added: 1, removed: 12, encoding: 'utf8' } });
  show();
  asked(write('one', 'new\n'));
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(screen.getByTestId('work-ask-title')).toHaveTextContent('Wants to overwrite src/cart.ts');
  expect(screen.getByTestId('work-ask-effect')).toHaveTextContent('All 12 lines there now go, and 1 line comes in');
  const text = screen.getByTestId('work-ask-text');
  expect(text).toHaveTextContent('old 3');
  expect(text).not.toHaveTextContent('old 4');
  expect(text).toHaveTextContent('new');
  expect(screen.getByTestId('work-ask-last-copy')).toHaveTextContent('not in the last commit');
  fireEvent.click(screen.getByRole('button', { name: 'Show 9 more lines that go' }));
  expect(text).toHaveTextContent('old 12');
  fireEvent.click(screen.getByRole('button', { name: 'Fold the lines that go' }));
  expect(text).not.toHaveTextContent('old 4');
});

it('lets no Allow out for a file that was changed since it was shown, and shows what goes now', async () => {
  const now = (lines: number): TaskAskFileOutput => ({ kind: 'there', lines, isCommitted: true, shows: { kind: 'rows', rows: [row('added', 1, 'new')], added: 1, removed: lines, encoding: 'utf8' } });
  held(now(1));
  show();
  asked(write('one', 'new\n'));
  await act(() => vi.advanceTimersByTimeAsync(1));
  held(now(39));
  await press('work-ask-allow');
  expect(send).not.toHaveBeenCalled();
  expect(screen.getByTestId('work-ask-held')).toHaveTextContent('39 lines go now, not 1');
  expect(screen.getByTestId('work-ask-effect')).toHaveTextContent('All 39 lines');
  await press('work-ask-allow');
  expect(send.mock.calls).toEqual([['one', { kind: 'allow-once' }]]);
});

it('takes no Allow while it still reads what would be lost, always a refusal, and says after two seconds that it could not see', async () => {
  held(new Promise(() => {}));
  show();
  asked(write('one', 'new\n'));
  expect(screen.queryByTestId('work-ask-reads')).toBeNull();
  await press('work-ask-allow');
  expect(screen.getByTestId('work-ask-reads')).toBeVisible();
  expect(send).not.toHaveBeenCalled();
  await act(() => vi.advanceTimersByTimeAsync(2_000));
  expect(screen.getByTestId('work-ask-effect')).toHaveTextContent('If the file exists, all that is in it now goes');
  await press('work-ask-allow');
  expect(send.mock.calls).toEqual([['one', { kind: 'allow-once' }]]);
});

it('never says that a file of a secret name is there, and why Atlas does not read it', async () => {
  held({ kind: 'not-shown', why: 'secret' });
  show();
  asked(write('one', 'PORT=1\n'));
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(screen.getByTestId('work-ask-title')).toHaveTextContent('Wants to write src/cart.ts');
  expect(screen.getByTestId('work-ask-why')).toHaveTextContent('Its name suggests secrets');
  expect(screen.getByTestId('work-ask-text')).toHaveTextContent('PORT=1');
});

it('holds an Allow once where the file cannot be looked at again, and says so', async () => {
  held({ kind: 'there', lines: 1, isCommitted: null, shows: { kind: 'rows', rows: [row('removed', 1, 'old'), row('added', 1, 'new')], added: 1, removed: 1, encoding: 'utf8' } });
  show();
  asked(write('one', 'new\n'));
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(screen.getByTestId('work-ask-last-copy')).toHaveTextContent('Could not check whether');
  held(new Promise(() => {}));
  await press('work-ask-allow');
  await act(() => vi.advanceTimersByTimeAsync(2_000));
  expect(send).not.toHaveBeenCalled();
  expect(screen.getByTestId('work-ask-held')).toHaveTextContent('Press again to allow it anyway');
  await press('work-ask-allow');
  await act(() => vi.advanceTimersByTimeAsync(2_000));
  expect(send.mock.calls).toEqual([['one', { kind: 'allow-once' }]]);
});

it('sends an Allow for a request that the program took back meanwhile, which the app refuses by itself', async () => {
  held({ kind: 'new' });
  show();
  asked(write('one', 'new\n'));
  await act(() => vi.advanceTimersByTimeAsync(1));
  held({ kind: 'not-asked' });
  await press('work-ask-allow');
  expect(send).toHaveBeenCalledTimes(1);
});

const overwrites = (lines: number, isCommitted: boolean | null = true): TaskAskFileOutput => ({ kind: 'there', lines, isCommitted, shows: { kind: 'rows', rows: [row('added', 1, 'new')], added: 1, removed: lines, encoding: 'utf8' } });

it('holds an Allow where a read that was under way put another loss on show after the press', async () => {
  held(overwrites(1));
  show();
  asked(write('one', 'new\n'));
  await act(() => vi.advanceTimersByTimeAsync(ANSWER_GUARD_MS + 1));
  const answers: ((file: TaskAskFileOutput) => void)[] = [];
  runtime.invoke.mockImplementation(invokeOf({ task_ask_file: () => new Promise<TaskAskFileOutput>((resolve) => answers.push(resolve)) }));
  act(() => void window.dispatchEvent(new Event('focus')));
  await press('work-ask-allow');
  expect(answers).toHaveLength(2);
  await act(async () => answers[0]!(overwrites(39)));
  await act(async () => answers[1]!(overwrites(39)));
  expect(send).not.toHaveBeenCalled();
  expect(screen.getByTestId('work-ask-held')).toHaveTextContent('39 lines go now, not 1');
});

it('drops an Allow that still looks at the file once the person refuses or types', async () => {
  held(overwrites(1));
  show();
  asked(write('one', 'new\n'));
  await act(() => vi.advanceTimersByTimeAsync(1));
  const answers: ((file: TaskAskFileOutput) => void)[] = [];
  runtime.invoke.mockImplementation(invokeOf({ task_ask_file: () => new Promise<TaskAskFileOutput>((resolve) => answers.push(resolve)) }));
  await press('work-ask-allow');
  expect(screen.getByTestId('work-ask-allow')).toHaveAttribute('aria-busy', 'true');
  fireEvent.change(screen.getByTestId('work-ask-reason'), { target: { value: 'keep it' } });
  await act(async () => answers[0]!(overwrites(1)));
  expect(send, 'words that only a refusal carries').not.toHaveBeenCalled();
  fireEvent.change(screen.getByTestId('work-ask-reason'), { target: { value: '' } });
  await press('work-ask-allow');
  send.mockResolvedValue('failed');
  await press('work-ask-deny');
  await act(async () => answers[1]!(overwrites(1)));
  expect(send.mock.calls).toEqual([['one', { kind: 'refuse', reason: '' }]]);
});

it('lets an Allow out where only what Git says of the same text is new', async () => {
  held(overwrites(1, null));
  show();
  asked(write('one', 'new\n'));
  await act(() => vi.advanceTimersByTimeAsync(1));
  held(overwrites(1, false));
  await press('work-ask-allow');
  expect(send.mock.calls).toEqual([['one', { kind: 'allow-once' }]]);
});

it('a person on their way to the question has the keyboard on it in Work, never on the card of the screen they leave', async () => {
  const { pageAsks } = await import('../../model/ask/page-asks');
  const { unmount } = show({ isOutsideWork: true });
  asked(command('one'));
  act(() => pageAsks.goTo('task'));
  expect(screen.getByTestId('work-ask-title')).not.toBe(document.activeElement);
  expect(screen.getByTestId('work-ask-status').textContent).not.toContain('semicolon');
  unmount();
  show();
  expect(screen.getByTestId('work-ask-title')).toBe(document.activeElement);
  expect(screen.getByTestId('work-ask-status').textContent).toContain('semicolon');
});
