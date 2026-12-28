import { act, cleanup, createEvent, fireEvent, render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it, vi } from 'vitest';

import { readNewTaskChoices } from '@/shared/lib/started-work/new-task-choices';
import { plannedStart } from '@/shared/lib/started-work/started-work.fixture';

import en from '../../../../../messages/en.json';
import { boxOf, type StartBox as Box } from '../../model/work/work-desk';
import { StartBox, type ProjectChoice } from './StartBox';

const newTaskSettings = vi.hoisted(() => vi.fn(async () => ({ kind: 'failed', failure: null })));
vi.mock('@/shared/lib/started-work/tauri-started-work-link', async (original) => ({ ...(await original<object>()), newTaskSettings }));
vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));

afterEach(() => {
  cleanup();
  localStorage.clear();
});

function draw(box: Partial<Box> = {}, unusable?: string, choice?: ProjectChoice) {
  const [onStart, onEdit, onPreview] = [vi.fn(), vi.fn(), vi.fn(async () => null)];
  render(
    <IntlProvider locale="en" messages={en}>
      <StartBox project={{ path: "/code/shop", name: "shop" }} box={{ ...boxOf({}, 'new'), text: 'fix login', preview: plannedStart, ...box }} nowMs={1_798_000_120_000} word="Start" presses={1} unusable={unusable} choice={choice} onEdit={onEdit} onPreview={onPreview} onStart={onStart} />
    </IntlProvider>,
  );
  return { onStart, onEdit, onPreview, field: screen.getByTestId('work-box-text') };
}

it('starts at Enter, and not at Shift+Enter, a held key, or the Enter that finishes a syllable', () => {
  const { onStart, field } = draw();
  fireEvent.keyDown(field, { key: 'Enter', isComposing: true, keyCode: 229 });
  fireEvent.keyDown(field, { key: 'Enter', shiftKey: true });
  fireEvent.keyDown(field, { key: 'Enter', repeat: true });
  expect(onStart).not.toHaveBeenCalled();
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(onStart).toHaveBeenCalledOnce();
});

it('starts an empty box with the button alone', () => {
  const { onStart, field } = draw({ text: '' });
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(onStart).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('work-box-start'));
  expect(onStart).toHaveBeenCalledOnce();
});

it('shows the branch it makes, and in its options where that begins, stands and what is missing', () => {
  const { onEdit } = draw({ areOptionsOpen: true });
  expect(screen.getByTestId('work-box-branch-name')).toHaveTextContent(plannedStart.branch);
  expect(screen.getByTestId('work-box-options')).toHaveTextContent('origin/main, fetched 1 min ago');
  expect(screen.getByTestId('work-box-options')).toHaveTextContent(plannedStart.folder);
  expect(screen.getByTestId('work-box-options')).toHaveTextContent('node_modules');
  fireEvent.change(screen.getByTestId('work-box-branch-field'), { target: { value: 'login' } });
  expect(onEdit).toHaveBeenLastCalledWith({ branch: 'login', refusal: null });
});

it('writes the home folder as ~, on one line whose whole path is its title', () => {
  draw({ areOptionsOpen: true, preview: { ...plannedStart, folder: '/Users/sample/dev/shop-worktrees/fix-login' } });
  const path = screen.getByTitle('/Users/sample/dev/shop-worktrees/fix-login');
  expect(path).toHaveTextContent('~/dev/shop-worktrees/fix-login');
});

it('lets the system rewrite nothing that is typed', () => {
  const { field } = draw();
  for (const [name, value] of [['spellcheck', 'false'], ['autocorrect', 'off'], ['autocapitalize', 'off']] as const) expect(field).toHaveAttribute(name, value);
});

it('keeps the sentence where nothing can start, and says why', () => {
  const { onStart, field } = draw({}, 'plain is not a Git repository');
  expect(field).toHaveValue('fix login');
  expect(screen.getByRole('alert')).toHaveTextContent('plain is not a Git repository');
  expect(screen.getByTestId('work-box-start')).toBeDisabled();
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(onStart).not.toHaveBeenCalled();
});

it('says in place of its promise why it cannot start', () => {
  draw({ preview: { ...plannedStart, problem: { is: 'nameTaken', free: 'fix-login-2' } } });
  expect(screen.getByTestId('work-box-start')).toBeDisabled();
  expect(screen.getByRole('alert')).toHaveTextContent('fix-login-2 is free');
});

it('says where a pasted picture goes, and takes pasted text as text', () => {
  const { field } = draw();
  const paste = (text: string) => {
    const event = createEvent.paste(field, { clipboardData: { getData: () => text, items: [{ kind: 'file', type: 'image/png' }] } });
    fireEvent(field, event);
  };
  paste('words');
  expect(screen.queryByRole('alert')).toBeNull();
  paste('');
  expect(screen.getByRole('alert')).toHaveTextContent('Paste');
});

it('says that the account let nothing start, keeps the text, and leads to Agents', () => {
  const { field } = draw({ refusal: { is: 'account', why: { is: 'folderGone' } } });
  const says = screen.getByTestId('work-box-says');
  expect(says).toHaveTextContent(en.workStatus.taskAccount.folderGone);
  expect(says).toHaveTextContent(en.workStatus.taskAccount.textKept);
  expect(screen.getByTestId('work-accounts')).toHaveAttribute('href', '/agents/');
  expect(field).toHaveValue('fix login');
  expect(screen.getByTestId('work-box-start')).toBeEnabled();
});

it('says before a press that Claude Code is missing, with the way to set it up, and can still be pressed', () => {
  const { onStart, field } = draw({ preview: { ...plannedStart, agentMissing: true } });
  expect(screen.getByRole('alert')).toHaveTextContent(en.workStatus.startWork.agentMissing);
  expect(screen.getByTestId('work-set-up-agent')).toHaveAttribute('href', '/agents/?tab=agents');
  expect(field).toHaveValue('fix login');
  fireEvent.click(screen.getByTestId('work-box-start'));
  expect(onStart).toHaveBeenCalledOnce();
});

it('says after a press that found no Claude Code that nothing was started, with the same way', () => {
  draw({ preview: { ...plannedStart, agentMissing: true }, refusal: { is: 'account', why: { is: 'noProgram' } } });
  expect(screen.getByRole('alert')).toHaveTextContent(en.workStatus.taskAccount.noProgram);
  expect(screen.getByTestId('work-set-up-agent')).toBeVisible();
  expect(screen.queryByTestId('work-accounts')).toBeNull();
  // Nothing is asked of a task that cannot start.
  expect(screen.queryByTestId('work-box-report')).toBeNull();
});

const projects = ['shop', 'blog'].map((name) => ({ name, path: `/dev/${name}` }));

it('starts nothing before a project is chosen, by button or Enter, and says what is missing', () => {
  const onChoose = vi.fn();
  const { onStart, field } = draw({}, undefined, { projects, chosen: null, onChoose });
  expect(screen.getByTestId('work-box-start')).toBeDisabled();
  expect(screen.getByTestId('work-box-start')).toHaveTextContent('Pick a project');
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(onStart).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'blog' }));
  expect(onChoose).toHaveBeenCalledWith('/dev/blog');
});

it('names the chosen project on the button that starts in it', () => {
  const { onStart } = draw({}, undefined, { projects, chosen: projects[0]!, onChoose: vi.fn() });
  expect(screen.getByRole('button', { name: 'shop' })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByRole('button', { name: 'Start in shop' }));
  expect(onStart).toHaveBeenCalledOnce();
});

it('puts many projects in one list', () => {
  const many = Array.from({ length: 7 }, (_, index) => ({ name: `p${index}`, path: `/dev/p${index}` }));
  draw({}, undefined, { projects: many, chosen: null, onChoose: vi.fn() });
  expect(screen.getAllByTestId('work-box-project')).toHaveLength(1);
});

it('has the sentence that goes behind the message in a hint of its own, and keeps the choice for the next box', () => {
  draw();
  expect(screen.getByTestId('work-box-report')).toBeChecked();
  expect(within(screen.getByRole('tooltip')).getByTestId('work-box-report-request').textContent).toBe(plannedStart.reportRequest);
  fireEvent.click(screen.getByTestId('work-box-report'));
  cleanup();
  draw();
  expect(screen.getByTestId('work-box-report')).not.toBeChecked();
});

it('offers no report for an empty message, before the answer about it too, nor for a command', () => {
  draw({ text: ' ' });
  expect(screen.queryByTestId('work-box-report')).toBeNull();
  cleanup();
  draw({ text: '/review', preview: { ...plannedStart, reportRequest: null } });
  expect(screen.queryByTestId('work-box-report')).toBeNull();
});

it('asks anew what Start would do as the tick changes', () => {
  vi.useFakeTimers();
  try {
    const { onPreview } = draw();
    act(() => vi.advanceTimersByTime(5000));
    onPreview.mockClear();
    fireEvent.click(screen.getByTestId('work-box-report'));
    act(() => vi.advanceTimersByTime(5000));
    expect(onPreview).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});

it('asks anew what Start would make once a setting of the project changed over it', async () => {
  vi.useFakeTimers();
  try {
    const { onPreview } = draw();
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    const before = onPreview.mock.calls.length;
    newTaskSettings.mockResolvedValueOnce({ kind: 'ok', value: { kind: 'no-repository' } } as never);
    await act(async () => {
      await readNewTaskChoices('/code/shop');
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(onPreview).toHaveBeenCalledTimes(before + 1);
  } finally {
    vi.useRealTimers();
  }
});

it('names no branch while nothing is written, where the kept folder is gone', () => {
  draw({ text: '', preview: { is: 'refused', why: { is: 'placeUnusable', folder: '/gone', inside: null } }, branchElsewhere: 'feat/work-1' });
  expect(screen.getByTestId('work-box-branch-name')).toBeEmptyDOMElement();
});
