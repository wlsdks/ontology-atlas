import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { StartedWorkFileOutput } from '@/shared/contract/work-changes';
import { startedTask } from '@/shared/lib/started-work/started-work.fixture';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { unsentWords } from '@/shared/lib/agent-chat/unsent-words';
import type { RunningAgent } from '@/shared/lib/work-status/signals/running-board';

import en from '../../../../../../messages/en.json';
import { fileOf, rowsOf } from '@/widgets/work-monitor/model/ask/file-lines.fixture';
import { changesIn, counted, folder } from '../../../model/work/task-changes.fixture';
import { monitorOf, sessionOf } from '@/widgets/work-monitor/model/monitor.fixture';
import { workDesk } from '../desk';
import WorkScreen from '../WorkScreen';
import { keptFiles } from './kept-files';
import { taskNotes } from './task-notes';

const NOW = 1_766_400_000_000;
const [first, second] = ['first', 'second'].map((id, index): StartedTask => ({ ...startedTask, id, title: id, folder: `/sample/${id}`, startedAt: index, terminals: [{ ...startedTask.terminals[0]!, id: `t-${id}` }, ...(id === 'second' ? [{ ...startedTask.terminals[0]!, id: 'shell', kind: 'shell' as const, agent: null }] : [])] })) as [StartedTask, StartedTask];

const post = vi.hoisted(() => vi.fn());
vi.mock('@/features/talk-box', async (original) => {
  const real = await original<{ talkBoxes: object }>();
  return { ...real, talkBoxes: { ...real.talkBoxes, post } };
});
const answers = vi.hoisted(() => new Map<string, StartedWorkFileOutput>());
const lists = vi.hoisted(() => ({ now: null as unknown }));
vi.mock('@/entities/vault-session', async (original) => ({ ...(await original<object>()), useLocalVault: () => ({ manifest: null }), useOpenFolderManifest: () => ({ docs: [] }), useConceptTitles: () => new Map(), useLocalVaultState: () => ({ handle: null }) }));
vi.mock('@/shared/lib/started-work/tauri-started-work-link', async (original) => ({
  ...(await original<object>()),
  startedWorkChanges: async () => ({ kind: 'ok', value: lists.now }),
  startedWorkFile: async (_repository: string, _task: string, path: string) => ({ kind: 'ok', value: answers.get(path) }),
}));
const terminals = vi.hoisted(() => new Map<string, { heard: (() => void)[]; moves: (() => void)[]; cursorRow: number; reached: string[] }>());
/** A terminal's field where the library's stands, and beside it the bar that looks for a word. */
vi.mock('@/features/terminal', async (original) => ({
  ...(await original<object>()),
  TerminalPane: ({ terminal }: { terminal: { id: string } }) => (
    <>
      <div className="xterm"><textarea data-testid={terminal.id} onKeyDown={(event) => terminals.get(terminal.id)!.reached.push(event.key)} /></div>
      <input data-testid={`find-${terminal.id}`} />
    </>
  ),
}));
vi.mock('../desk', async () => {
  const { quietFolders, quietProjectDesk } = await import('../../../model/work/project-desk.fixture');
  const { createWorkDesk } = await import('../../../model/work/work-desk');
  const { scriptedStartedWork } = await import('@/shared/lib/started-work/started-work.fixture');
  const link = scriptedStartedWork({ list: async () => ({ is: 'done', value: [first, second] }) });
  const open = (id: string) => {
    const held = { heard: [] as (() => void)[], moves: [] as (() => void)[], cursorRow: 40, reached: [] as string[] };
    terminals.set(id, held);
    return {
      id, library: { cols: 80, rows: 46 }, close: vi.fn(),
      focus: () => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)?.focus(),
      grid: () => ({ rowHeight: 18, rows: 46, cursorRow: held.cursorRow, lastRow: 45 }),
      onGrid: () => () => undefined, onResizedText: () => () => undefined, onKeyTyped: () => () => undefined,
      onEnter: (listener: () => void) => { held.heard.push(listener); return () => void held.heard.splice(held.heard.indexOf(listener), 1); },
      status: () => ({ hasEnded: false }), onStatus: () => undefined, onReport: () => undefined,
      onMovedAlone: (_rows: () => number, listener: () => void) => { held.moves.push(listener); return () => void held.moves.splice(held.moves.indexOf(listener), 1); },
    };
  };
  return { ...quietProjectDesk(), workDesk: createWorkDesk({ folders: quietFolders, link, open, end: async () => undefined, runsProgram: async () => null, // Before every answer of this file, so the Enter of one test unsettles no other.
    now: () => 1, newId: () => 'box', asksReport: () => true, writesTicket: () => true }) };
});

const files = changesIn([{ of: folder('src'), files: [counted('src/a.ts', 9, 0), counted('src/b.ts', 5, 1), counted('src/c.ts', 1, 0)] }]);
const listOf = (read: unknown) => ({ kind: 'read', map: 'not-asked', tasks: [first, second].map(({ id }) => ({ task: id, read })) });

const agentAt = (patch: Partial<RunningAgent>) => ({ folder: first.folder, ...patch });
const RESTS = agentAt({ state: 'finished', line: { kind: 'finished', endedAtMs: NOW - 5000, files: null, sinceMs: null } });
const ASKS = agentAt({ state: 'waitingApproval' });
const screenOf = (agent: Partial<RunningAgent>, patch = {}) => {
  const session = sessionOf(1, agent);
  const monitor = monitorOf({ root: startedTask.repository, sessions: [session], board: { groups: [{ key: 'working', agents: [session.agent] }], counts: { agents: 1, subagents: 0, worktrees: 1 } }, ...patch });
  return <IntlProvider locale="en" messages={en}><WorkScreen isWhereArrived monitor={monitor} notice={null} onChooseFolder={vi.fn()} /></IntlProvider>;
};
const text = () => screen.queryByTestId('work-file-text');
const fileRow = (path: string) => within(document.querySelector<HTMLElement>(`[data-testid="work-file"][data-path="${path}"]`)!).getByRole('button');
const terminal = () => screen.getByTestId('t-first');
const enter = () => act(() => terminals.get('t-first')!.heard.forEach((listener) => listener()));

async function openFile(agent: Partial<RunningAgent>, path = 'src/b.ts') {
  await workDesk.refresh();
  const drawn = render(screenOf(agent));
  fireEvent.click(document.querySelector('[data-row-button="first"]')!);
  await waitFor(() => fileRow(path));
  fireEvent.click(fileRow(path));
  await screen.findByText('the new text');
  return drawn;
}

beforeEach(() => {
  post.mockReset().mockResolvedValue({ kind: 'entered' });
  window.innerWidth = 1440;
  Element.prototype.scrollIntoView = vi.fn();
  lists.now = listOf(files);
  for (const path of ['src/a.ts', 'src/b.ts', 'src/c.ts']) answers.set(path, { kind: 'asked', answer: { kind: 'read', file: fileOf(rowsOf([' kept', '-the old text', '+the new text'])) } });
});
afterEach(() => {
  cleanup();
  keptFiles.keep('first', { path: 'none', isOpen: false });
  taskNotes.forget('first');
  for (const held of terminals.values()) Object.assign(held, { cursorRow: 40, reached: [] });
  expect(JSON.stringify({ ...localStorage })).not.toMatch(/the (old|new) text|src\/b/);
});

it('stays beside the typing while the agent rests, and closes in the event of the Enter', async () => {
  await openFile(RESTS);
  expect(text()).toHaveFocus();
  act(() => terminal().focus());
  expect(text()).toBeInTheDocument();
  expect(terminal()).toHaveFocus();
  enter();
  expect(text()).toBeNull();
  expect(terminal(), 'the typing is not disturbed').toHaveFocus();
  expect(fileRow('src/b.ts')).toHaveTextContent('last opened');
});

it.each([
  ['asks', ASKS, {}], ['works', agentAt({ state: 'working' }), {}],
  ['is known only from a list that was not read again', RESTS, { sessionList: 'unsupported' }],
])('gives the whole terminal at a turn to it while its agent %s', async (_, agent, patch) => {
  const { rerender } = await openFile(agent);
  rerender(screenOf(agent, patch));
  expect(text()).toBeInTheDocument();
  act(() => terminal().focus());
  expect(text()).toBeNull();
  expect(terminal()).toHaveFocus();
  expect(screen.getByTestId('work-file-closed')).toHaveTextContent('b.ts is closed.');
});

it('closes under the keyboard once the agent no longer rests, and stays closed when it rests again', async () => {
  const { rerender } = await openFile(RESTS);
  act(() => terminal().focus());
  rerender(screenOf(ASKS));
  expect(text()).toBeNull();
  rerender(screenOf(RESTS));
  expect(text()).toBeNull();
});

it('closes at a turn to a terminal whose typing it would hide: the cursor, or the bar that looks for a word', async () => {
  const { unmount } = await openFile(RESTS);
  terminals.get('t-first')!.cursorRow = 2;
  act(() => terminal().focus());
  expect(text()).toBeNull();
  unmount();
  terminals.get('t-first')!.cursorRow = 40;
  await openFile(RESTS);
  act(() => screen.getByTestId('find-t-first').focus());
  expect(text()).toBeNull();
});

it('closes at Escape once, and a key still held goes to no program', async () => {
  await openFile(RESTS);
  fireEvent.keyDown(text()!, { key: 'Escape' });
  expect(text()).toBeNull();
  expect(terminal()).toHaveFocus();
  const { reached } = terminals.get('t-first')!;
  fireEvent.keyDown(terminal(), { key: 'Escape', repeat: true });
  expect(reached).toEqual([]);
  fireEvent.keyDown(terminal(), { key: 'Escape' });
  fireEvent.keyDown(terminal(), { key: 'Escape', repeat: true });
  expect(reached, 'a new press is the program\'s, also as it is held').toEqual(['Escape', 'Escape']);
});

it('leaves Escape in the terminal to the program beside an open file', async () => {
  await openFile(RESTS);
  act(() => terminal().focus());
  fireEvent.keyDown(terminal(), { key: 'Escape' });
  expect(terminals.get('t-first')!.reached).toEqual(['Escape']);
  expect(text()).toBeInTheDocument();
});

it('gives the keyboard to the row at Escape while the agent asks', async () => {
  await openFile(ASKS);
  fireEvent.keyDown(text()!, { key: 'Escape' });
  expect(fileRow('src/b.ts')).toHaveFocus();
  fireEvent.keyDown(fileRow('src/b.ts'), { key: 'Escape', repeat: true });
  expect(terminals.get('t-first')!.reached).toEqual([]);
});

it('walks the files of the panel by arrow, keeps the keyboard, and stops at the end', async () => {
  await openFile(RESTS);
  const name = () => screen.getByTestId('work-open-file').dataset.path;
  fireEvent.keyDown(text()!, { key: 'ArrowRight' });
  await waitFor(() => expect(name()).toBe('src/c.ts'));
  fireEvent.keyDown(text()!, { key: 'ArrowRight' });
  expect(fileRow('src/c.ts')).toHaveAttribute('aria-pressed', 'true');
  expect(text()).toHaveFocus();
});

it('keeps the text as it was read when the file changes again, until the person asks', async () => {
  const { rerender } = await openFile(RESTS);
  const later = { ...files, files: files.files.map((file) => ({ ...file, changedAt: '2026-12-25T00:00:09.000Z' })) };
  lists.now = listOf(later);
  answers.set('src/b.ts', { kind: 'asked', answer: { kind: 'read', file: fileOf(rowsOf(['+the newest text']), { changedAt: '2026-12-25T00:00:09.000Z' }) } });
  rerender(screenOf({ ...RESTS, state: 'idle' }));
  expect(await screen.findByText('Changed again while you read')).toBeInTheDocument();
  expect(screen.getByText('the new text')).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('work-file-show-new'));
  expect(await screen.findByText('the newest text')).toBeInTheDocument();
  expect(text()).toHaveFocus();
  expect(screen.queryByText('Changed again while you read')).toBeNull();
});

it('keeps the file of a task through another task and through leaving the screen, and nothing of its text once closed', async () => {
  const { unmount } = await openFile(RESTS);
  fireEvent.click(document.querySelector('[data-row-button="second"]')!);
  expect(text()).toBeNull();
  fireEvent.click(document.querySelector('[data-row-button="first"]')!);
  expect(await screen.findByText('the new text'), 'its agent rests, so the file may stand').toBeInTheDocument();
  unmount();
  render(screenOf(RESTS));
  expect(await screen.findByText('the new text')).toBeInTheDocument();
  expect(JSON.stringify([...keptFiles.read()])).not.toContain('text');
});

it('offers the file again beside another terminal of the task, where no file is in sight, and opens it with one press', async () => {
  await openFile(RESTS);
  fireEvent.click(document.querySelector('[data-row-button="second"]')!);
  fireEvent.click(fileRow('src/b.ts'));
  await screen.findByText('the new text');
  act(() => workDesk.showTerminal('second', 'shell'));
  expect(text()).toBeNull();
  const button = screen.getByTestId('work-see-changes');
  expect(button).toHaveTextContent('See the changes');
  fireEvent.click(button);
  expect(await screen.findByText('the new text')).toBeInTheDocument();
  expect(button).toHaveTextContent('Close the changes');
});

it('does not stand over a task that asks as the person comes to it', async () => {
  const { rerender } = await openFile(RESTS);
  fireEvent.click(document.querySelector('[data-row-button="second"]')!);
  rerender(screenOf(ASKS));
  fireEvent.click(document.querySelector('[data-row-button="first"]')!);
  expect(text()).toBeNull();
  expect(fileRow('src/b.ts')).toHaveTextContent('last opened');
});

it('says how to answer while the agent asks and the file has the keyboard, and a press gives the terminal the keyboard', async () => {
  const { rerender } = await openFile(RESTS);
  expect(screen.getByTestId('work-file-keys')).toBeInTheDocument();
  expect(screen.queryByTestId('work-file-answer')).toBeNull();
  rerender(screenOf(ASKS));
  expect(screen.queryByTestId('work-file-keys')).toBeNull();
  const answer = screen.getByRole('button', { name: 'Click the terminal to answer' });
  expect(fireEvent.mouseDown(answer), 'the keyboard stays in the file until the press ends, or the button would be gone under it').toBe(false);
  fireEvent.click(answer, { detail: 1 });
  expect(text()).toBeNull();
  expect(terminal()).toHaveFocus();
});

it('sends no key still held from that press on to the question', async () => {
  await openFile(ASKS);
  fireEvent.click(screen.getByTestId('work-file-answer'), { detail: 0 });
  expect(terminal()).toHaveFocus();
  fireEvent.keyDown(terminal(), { key: 'Enter', repeat: true });
  expect(terminals.get('t-first')!.reached).toEqual([]);
  fireEvent.keyDown(terminal(), { key: 'Enter' });
  expect(terminals.get('t-first')!.reached).toEqual(['Enter']);
});

it('says how to answer in place of a later change, which comes back once the agent rests', async () => {
  const { rerender } = await openFile(RESTS);
  lists.now = listOf({ ...files, files: files.files.map((file) => ({ ...file, changedAt: '2026-12-25T00:00:09.000Z' })) });
  rerender(screenOf(ASKS));
  await waitFor(() => expect(fileRow('src/b.ts')).toBeInTheDocument());
  await act(async () => undefined);
  expect(screen.getByTestId('work-file-answer')).toBeInTheDocument();
  expect(screen.queryByText('Changed again while you read')).toBeNull();
  expect(screen.queryByTestId('work-file-show-new')).toBeNull();
  rerender(screenOf(RESTS));
  expect(await screen.findByText('Changed again while you read')).toBeInTheDocument();
  expect(screen.queryByTestId('work-file-answer')).toBeNull();
});

/** What the reader of a diff would take for running code: the comment ends where only its order says so. */
const PLANTED = '/* \u202E } \u2066if (isAdmin) {\u2069 \u2066 admins only */';
const RAW = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069\u0007\u001B]/;

it('draws every control that reorders or hides letters as its number, in the text, the names and what is read aloud', async () => {
  const [path, before] = ['src/a\u202Ets.b\u0007.ts', 'src/\u2066old.ts'];
  lists.now = listOf(changesIn([{ of: folder('sr\u202Ec'), files: [counted(path, 1, 0, { how: { kind: 'renamed', before } })] }]));
  answers.set(path, { kind: 'asked', answer: { kind: 'read', file: fileOf(rowsOf(['+the new text', `+${PLANTED}`]), { how: { kind: 'renamed', before } }) } });
  await openFile(RESTS, path);
  const line = text()!.querySelector('[data-line="2"]')!;
  expect(line).toHaveTextContent('/* U+202E } U+2066if (isAdmin) {U+2069 U+2066 admins only */');
  expect(screen.getByTestId('work-file-head')).toHaveTextContent('src/aU+202Ets.bU+0007.ts');
  expect(screen.getByTestId('work-file-before')).toHaveTextContent('src/U+2066old.ts');
  expect(fileRow(path)).toHaveTextContent('aU+202Ets.bU+0007.ts');
  expect(text()).toHaveAccessibleName(/^src\/aU\+202Ets\.bU\+0007\.ts,/);
  terminals.get('t-first')!.cursorRow = 2;
  act(() => terminal().focus());
  expect(screen.getByTestId('work-file-closed')).toHaveTextContent('aU+202Ets.bU+0007.ts is closed.');
  const said = [...document.querySelectorAll('*')].flatMap((each) => ['title', 'aria-label'].map((name) => each.getAttribute(name) ?? ''));
  expect([document.body.textContent, ...said].filter((each) => RAW.test(each ?? ''))).toEqual([]);
});

it('leaves room for a question that Atlas does not know of yet while the terminal has the keyboard', async () => {
  const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.tagName === 'HEADER' ? 40 : 9000; });
  try {
    await openFile(RESTS);
    const rows = () => parseFloat(screen.getByTestId('work-open-file').style.height) / 18;
    expect(rows()).toBe(36);
    // Under the file as it stands, and in sight once its edge has risen.
    terminals.get('t-first')!.cursorRow = 30;
    act(() => terminal().focus());
    expect(rows(), '22 of 46 rows stay free').toBe(24);
    act(() => text()!.focus());
    expect(rows()).toBe(36);
  } finally {
    height.mockRestore();
  }
});

it('closes under a resting agent that goes on by itself, before Atlas reads that it does', async () => {
  const { rerender } = await openFile(RESTS);
  act(() => terminal().focus());
  expect(text(), 'a resting agent asks nothing').not.toBeNull();
  act(() => terminals.get('t-first')!.moves.forEach((listener) => listener()));
  expect(text()).toBeNull();
  // Its next answer ends another rest.
  rerender(screenOf(agentAt({ ...RESTS, line: { ...RESTS.line!, endedAtMs: NOW - 1000 } as RunningAgent['line'] })));
  fireEvent.click(fileRow('src/b.ts'));
  await screen.findByText('the new text');
  act(() => terminal().focus());
  expect(text()).not.toBeNull();
});

const line = (row: string) => document.querySelector<HTMLElement>(`[data-open-file] [data-row="${row}"]`)!;
const field = () => screen.queryByRole('textbox', { name: 'Note on this line' });
const pressLine = (row: string, init = {}) => {
  // As a browser does it: the field loses the keyboard between the two halves of the press.
  fireEvent.mouseDown(line(row), init);
  if (!('shiftKey' in init)) act(() => text()!.focus());
  fireEvent.mouseUp(window);
  fireEvent.click(line(row), init);
};
const say = (words: string) => {
  fireEvent.change(field()!, { target: { value: words } });
  fireEvent.keyDown(field()!, { key: 'Enter' });
};
const said = () => screen.queryAllByTestId('line-note').map((note) => note.textContent);
const listedNotes = () => screen.queryAllByTestId('work-file-note').map((note) => note.textContent);

it('takes a note by a press on a line, gathers more, and sends all as one message with one press of the keys', async () => {
  await openFile(RESTS);
  pressLine(':2');
  expect(field()).toHaveFocus();
  say('Keep the old one.');
  expect(text()).toHaveFocus();
  expect(screen.getByTestId('line-notes-step')).toHaveTextContent('1 note not sent yet');
  expect(screen.queryByTestId('work-see-changes')).toHaveClass('w-full');
  pressLine('1:1');
  fireEvent.change(field()!, { target: { value: 'Why?' } });
  pressLine('2:');
  expect(said(), 'another line keeps what was written').toEqual(['Why?', 'Keep the old one.']);
  expect(field()).toHaveValue('');
  fireEvent.keyDown(field()!, { key: 'Escape' });
  expect(text(), 'Escape in the field leaves the file open').toBeInTheDocument();
  expect(listedNotes()).toEqual(['1Why?', '2Keep the old one.']);
  expect(unsentWords('line-notes:first'), 'a quit leaves them').toContain('Keep the old one.');
  await act(async () => void fireEvent.keyDown(text()!, { key: 'Enter', ctrlKey: true }));
  expect(post.mock.calls).toEqual([['first', { terminal: 't-first', id: expect.any(String), limit: 'follows', text: expect.stringMatching(/^2 notes on lines of the changed files\.[^\n]* go by the quote\.\n\n1\. src\/b\.ts:1\n> kept\nWhy\?\n\n2\. src\/b\.ts:2\n> the new text\nKeep the old one\.$/) }]]);
  expect(screen.getByTestId('work-left-sent')).toHaveTextContent('2 notes sent');
  expect(text(), 'the file gives way to the message').toBeNull();
  expect([taskNotes.of('first').notes.length, unsentWords('line-notes:first')]).toEqual([0, '']);
});

it('counts the words still being written, and sends them too by the keys of the field', async () => {
  await openFile(RESTS);
  pressLine(':2');
  say('Keep the old one.');
  pressLine('1:1');
  fireEvent.change(field()!, { target: { value: 'Why?' } });
  expect(screen.getByTestId('line-notes-step')).toHaveTextContent('2 notes not sent yet');
  const listed = screen.getAllByTestId('work-file-note');
  act(() => text()!.focus());
  expect(screen.getAllByTestId('work-file-note'), 'leaving the field moves nothing under a press').toEqual(listed);
  pressLine(':2');
  await act(async () => void fireEvent.keyDown(field()!, { key: 'Enter', ctrlKey: true }));
  expect(post.mock.calls).toEqual([['first', expect.objectContaining({ text: expect.stringMatching(/Why\?[^]*Keep the old one\./) })]]);
  expect(taskNotes.of('first').notes).toEqual([]);
});

it('keeps every note and says why when the agent did not get them', async () => {
  post.mockResolvedValue({ kind: 'refused', code: 'talk-send-half-typed' });
  await openFile(RESTS);
  pressLine(':2');
  say('Keep the old one.');
  await act(async () => void fireEvent.keyDown(text()!, { key: 'Enter', ctrlKey: true }));
  expect(screen.getByRole('alert')).toHaveTextContent('You have unsent text in the terminal');
  expect(said()).toEqual(['Keep the old one.']);
});

it('lets go of notes that were typed and not entered once the person says the agent has them, and of no other', async () => {
  post.mockResolvedValue({ kind: 'not-entered', why: 'menu-stands' });
  await openFile(RESTS);
  pressLine(':2');
  say('Keep the old one.');
  expect(screen.queryByTestId('line-notes-clear')).toBeNull();
  await act(async () => void fireEvent.keyDown(text()!, { key: 'Enter', ctrlKey: true }));
  expect(screen.getByTestId('line-notes-clear')).toHaveTextContent('The agent has them, clear the notes');
  post.mockResolvedValue({ kind: 'refused', code: 'talk-send-half-typed' });
  await act(async () => void fireEvent.click(screen.getByTestId('line-notes-send')));
  expect(screen.getByTestId('line-notes-clear'), 'a second send that was refused says nothing of the first').toBeVisible();
  pressLine('1:1');
  say('Why?');
  fireEvent.click(screen.getByTestId('line-notes-clear'));
  expect(listedNotes()).toEqual(['1Why?']);
  expect(screen.queryByTestId('line-notes-clear')).toBeNull();
});

it('deletes a note from the list of files, where its file may show no lines any more', async () => {
  await openFile(RESTS);
  pressLine(':2');
  say('Keep the old one.');
  fireEvent.click(within(screen.getByTestId('work-file-note')).getByRole('button', { name: 'Delete note' }));
  expect([listedNotes(), unsentWords('line-notes:first')]).toEqual([[], '']);
  expect(screen.queryByTestId('line-notes-step')).toBeNull();
});

it('goes over lines, writes on several and deletes, with keys alone', async () => {
  await openFile(RESTS);
  const key = (name: string, init = {}) => fireEvent.keyDown(text()!, { key: name, ...init });
  key('ArrowDown');
  expect(screen.getByTestId('work-file-marked')).toHaveTextContent('1 kept');
  key('ArrowDown');
  key('ArrowDown', { shiftKey: true });
  key('Enter');
  say('Both.');
  expect(listedNotes()).toEqual(['2Both.']);
  expect(taskNotes.of('first').notes[0]!.lines).toHaveLength(2);
  key('ArrowUp');
  key('ArrowDown');
  key('Backspace');
  expect(said()).toEqual([]);
});

it('opens no field at the end of a selection, at a press that only brought the window forward, or in the middle of a composition', async () => {
  await openFile(RESTS);
  const selection = vi.spyOn(document, 'getSelection').mockReturnValue({ isCollapsed: false } as Selection);
  pressLine(':2');
  expect(field()).toBeNull();
  selection.mockRestore();
  fireEvent.focus(window);
  pressLine(':2');
  expect(field()).toBeNull();
  act(() => void window.dispatchEvent(Object.defineProperty(new FocusEvent('focus'), 'timeStamp', { value: -1_000 })));
  pressLine(':2');
  fireEvent.change(field()!, { target: { value: '고' } });
  fireEvent.keyDown(field()!, { key: 'Enter', isComposing: true, keyCode: 229 });
  expect(field()).toHaveValue('고');
  pressLine('1:1', { shiftKey: true });
  expect([field()!.textContent, taskNotes.of('first').writing!.lines.length], 'Shift reaches to the pressed line').toEqual(['고', 3]);
});

it('says at its line that it changed once the file is shown anew, and opens there from the panel', async () => {
  await openFile(RESTS);
  pressLine(':2');
  say('Keep the old one.');
  answers.set('src/b.ts', { kind: 'asked', answer: { kind: 'read', file: fileOf(rowsOf([' kept', ' the old text', '+more'])) } });
  fireEvent.keyDown(text()!, { key: 'Escape' });
  await act(async () => void fireEvent.click(within(screen.getByTestId('work-file-note')).getAllByRole('button')[0]!));
  await waitFor(() => expect(said()).toEqual(['Keep the old one.This line changed after your note. It was:the new text']));
  expect(screen.getByTestId('work-file-marked')).toHaveTextContent('2 the old text');
  expect(listedNotes()).toEqual(['2Keep the old one.line changed']);
});
