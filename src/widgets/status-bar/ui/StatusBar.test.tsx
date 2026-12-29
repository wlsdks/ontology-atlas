import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { useAgentAccounts } from '@/features/agent-accounts';
import type { AccountRow, AccountUsage } from '@/shared/lib/agent-accounts/agent-accounts-link';
import { twoAccounts } from '@/shared/lib/agent-accounts/agent-accounts.fixture';
import type { ComputerLine, ThisComputer } from '@/shared/lib/work-status/this-computer';
import type { WorkInTheBar } from '@/shared/lib/work-status/work-in-the-bar';
import { waitFor } from '@/tests/helpers/wait-for';
import en from '../../../../messages/en.json';

const told = vi.hoisted(() => ({ computer: 'reading' as unknown, work: null as unknown, isLoadOn: true, accounts: [] as unknown[] }));
vi.mock('@/shared/lib/work-status/this-computer', () => ({ useThisComputer: () => told.computer }));
vi.mock('@/shared/lib/work-status/work-in-the-bar', () => ({ useWorkInTheBar: () => told.work }));
vi.mock('@/shared/lib/preferences/work-status-preferences', async (original) => ({ ...(await original<object>()), useLoadReadEnabled: () => told.isLoadOn }));
vi.mock('@/shared/lib/agent-accounts/tauri-agent-accounts-link', () => ({ agentAccountsLink: { list: async () => ({ is: 'done', value: { accounts: told.accounts, chosen: null } }), whoIsSignedIn: async () => null, rename: async () => ({ is: 'done', value: null }) } }));

import { StatusBar } from './StatusBar';

const calm: ComputerLine = { cpuPercent: 14, cpuCores: 2.5, coreCount: 18, memoryPercent: 48, memoryUsedGb: 31, memoryTotalGb: 64, memoryUsedBytes: 31 * 1024 ** 3, memoryTotalBytes: 64 * 1024 ** 3, isMemoryShort: false, ports: 10 };
const tell = (computer: ThisComputer, work: WorkInTheBar | null = null) => Object.assign(told, { computer, work });

const figures = (percent: number): AccountUsage => ({ is: 'figures', fiveHour: { percent, resetsAt: Date.now() + 3_600_000 }, weekly: null, readAt: Date.now() });
const [terminal, work] = twoAccounts.accounts as [AccountRow, AccountRow];

function draw() {
  const presses = { onComputer: vi.fn(), onTrees: vi.fn(), onUsage: vi.fn() };
  render(<IntlProvider locale="en" messages={en}><StatusBar isComputerOpen={false} isOnComputer={false} isOnTrees={false} {...presses} /></IntlProvider>);
  return presses;
}

beforeEach(() => {
  Object.assign(told, { computer: 'reading', work: null, isLoadOn: true, accounts: [] });
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)');
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('says a figure that is not known in a word, never as a zero', () => {
  tell('unread');
  draw();
  expect(screen.getByTestId('work-computer')).toHaveTextContent(en.statusBar.unread);
  expect(screen.getByTestId('work-computer')).not.toHaveTextContent('%');
});

it('gives the shares and the ports of this computer, and keeps the place of a share without a rate', () => {
  tell({ ...calm, cpuPercent: null });
  draw();
  const item = screen.getByTestId('work-computer');
  expect(item).toHaveTextContent('48%');
  expect(item).toHaveTextContent('10');
  expect(item).toHaveTextContent(`${en.statusBar.cpu}–`);
});

it('offers no computer where the system tells nothing of itself', () => {
  tell('none');
  draw();
  expect(screen.queryByTestId('work-computer')).toBeNull();
  expect(screen.getByTestId('work-worktrees')).toBeVisible();
});

it('says that the reading is off, and offers nothing on Linux, where turning it on would read nothing', () => {
  told.isLoadOn = false;
  draw();
  expect(screen.getByTestId('work-computer')).toHaveTextContent(en.statusBar.off);
  cleanup();
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (X11; Linux x86_64)');
  draw();
  expect(screen.queryByTestId('work-computer')).toBeNull();
});

it('names the space that is left only while the disk runs short, and each press goes to its own place', () => {
  tell(calm, { trees: { count: 7, says: '2 with changes' }, freeGb: null });
  draw();
  expect(screen.queryByTestId('work-disk')).toBeNull();
  expect(screen.getByTestId('work-worktrees')).toHaveAttribute('title', '7 · 2 with changes');
  cleanup();
  tell(calm, { trees: null, freeGb: 61 });
  const presses = draw();
  expect(screen.getByTestId('work-disk')).toHaveTextContent('61 GB left on disk');
  fireEvent.click(screen.getByTestId('work-worktrees'));
  expect(presses.onTrees).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByTestId('work-disk'));
  expect(presses.onComputer).toHaveBeenCalledOnce();
});

it('shows the plan of an account that told its figures, the one of new tasks first, and of nobody who is signed out', async () => {
  told.accounts = [
    { ...work, usage: figures(91.4) },
    { ...terminal, usage: figures(43) },
    { ...work, id: 'left', name: 'Left', isSignedOut: true, usage: figures(12) },
    { ...work, id: 'gone', name: 'Gone', folderIsThere: false, usage: figures(12) },
  ];
  const { onUsage } = draw();
  const usage = await screen.findByTestId('status-bar-usage');
  expect([...usage.querySelectorAll('[data-account]')].map((each) => each.getAttribute('data-account'))).toEqual(['computer']);
  // A narrow window names one; the other is counted, and told in the words of the press.
  expect(usage).toHaveTextContent('+1');
  expect(usage.getAttribute('aria-label')).toMatch(/43%.*Work, 5-hour 91%/);
  expect(usage.getAttribute('aria-label')).not.toMatch(/Left|Gone/);
  fireEvent.click(usage);
  expect(onUsage).toHaveBeenCalledOnce();
});

it("calls the terminal's account by the name it was given, as soon as it is given", async () => {
  told.accounts = [{ ...terminal, usage: figures(43) }, { ...work, usage: figures(91.4) }];
  draw();
  const usage = await screen.findByTestId('status-bar-usage');
  expect(usage).toHaveTextContent('Terminal account');
  told.accounts = [{ ...terminal, name: 'Home', usage: figures(43) }, { ...work, usage: figures(91.4) }];
  const { result } = renderHook(() => useAgentAccounts());
  await waitFor(() => expect(result.current?.list.is).toBe('read'));
  act(() => result.current!.rename('computer', 'Home'));
  await waitFor(() => expect(usage).toHaveTextContent('Home'));
  expect(usage).not.toHaveTextContent('Terminal account');
});

it('says what brings the first figure, and leads there', async () => {
  told.accounts = [{ ...terminal, usage: { is: 'afterAnswer' } }, { ...work, isSignedOut: true }];
  const { onUsage } = draw();
  const line = await screen.findByTestId('status-bar-usage');
  expect(line).toHaveTextContent(en.statusBar.usageAfterWork);
  fireEvent.click(line);
  expect(onUsage).toHaveBeenCalledOnce();
  cleanup();
  told.accounts = [{ ...terminal, isSignedOut: true }, { ...work, isSignedOut: true }];
  draw();
  expect(await screen.findByTestId('status-bar-usage')).toHaveTextContent(en.statusBar.usageSignIn);
});

it('has no line for plans where the shell decides the account, since no press here brings a figure', async () => {
  told.accounts = [{ ...terminal, shellDecides: true }, { ...work, folderIsThere: false }];
  draw();
  await act(async () => {});
  expect(screen.queryByTestId('status-bar-usage')).toBeNull();
});

it('is the open page on the page of the computer, where it raises no dialog', () => {
  tell(calm);
  const presses = { onComputer: vi.fn(), onTrees: vi.fn(), onUsage: vi.fn() };
  render(<IntlProvider locale="en" messages={en}><StatusBar isComputerOpen={false} isOnComputer isOnTrees={false} {...presses} /></IntlProvider>);
  const button = screen.getByTestId('work-computer');
  expect(button).toHaveAttribute('aria-current', 'page');
  expect(button).not.toHaveAttribute('aria-expanded');
  expect(button).not.toHaveAttribute('aria-haspopup');
});
