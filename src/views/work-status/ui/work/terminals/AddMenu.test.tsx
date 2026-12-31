import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import messages from '../../../../../../messages/en/workStatus.json';

const terminalPlace = vi.hoisted(() => vi.fn());
vi.mock('@/shared/lib/started-work/tauri-started-work-link', async (original) => ({ ...(await original<object>()), terminalPlace }));

import { AddMenu } from './AddMenu';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const onBrowse = vi.fn();
const press = async (isProjectFolder = false) => {
  render(
    <IntlProvider locale="en" messages={{ workStatus: messages }}>
      <AddMenu branch="main" name="shop" place="task-1" agents={[{ line: 'claude', name: 'Claude Code', agent: 'claudeCode', isSignedOut: false, isAccountUnknown: false, usage: null }]} isProjectFolder={isProjectFolder} onOpen={vi.fn()} onBrowse={onBrowse} />
    </IntlProvider>,
  );
  fireEvent.click(screen.getByTestId('work-add-tab'));
  await act(() => vi.advanceTimersByTimeAsync(100));
};

it('offers the commands of the very folder and names the branch it is on as it opens', async () => {
  terminalPlace.mockResolvedValue({ branch: 'fix/cart', commands: [{ line: 'pnpm test', text: 'vitest --run --project unit' }] });
  await press();
  expect(terminalPlace).toHaveBeenCalledWith('task-1');
  expect(screen.getByTestId('work-add-where')).toHaveTextContent('fix/cart');
  expect(screen.getByTestId('work-add-command')).toHaveAttribute('title', 'vitest --run --project unit');
});

it('says of a project\'s own folder whose it is, and that an agent there changes its files', async () => {
  terminalPlace.mockResolvedValue({ branch: 'main', commands: [] });
  await press();
  expect(screen.queryByTestId('work-add-changes'), 'a worktree is the task\'s own').toBeNull();
  cleanup();
  await press(true);
  expect(screen.getByTestId('work-add-where')).toHaveTextContent('shop · main');
  expect(screen.getByTestId('work-add-changes')).toHaveTextContent('Changes the files in the project folder directly');
});

it('opens with what it knows where the folder answers late', async () => {
  terminalPlace.mockReturnValue(new Promise(() => undefined));
  await press();
  expect(screen.queryByTestId('work-add-where')).toBeNull();
  await act(() => vi.advanceTimersByTimeAsync(200));
  expect(screen.getByTestId('work-add-where')).toHaveTextContent('main');
});

it('opens a browser tab, and says where a page will open in the person\'s own browser', async () => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (X11; Linux x86_64)');
  terminalPlace.mockResolvedValue(null);
  await press();
  expect(screen.getByTestId('work-add-browser')).toHaveTextContent('In your browser');
  fireEvent.click(screen.getByTestId('work-add-browser'));
  expect(onBrowse).toHaveBeenCalledOnce();
});
