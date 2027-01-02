import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { useAgentAccounts } from '@/features/agent-accounts';
import type { AccountRow, AccountUsage } from '@/shared/lib/agent-accounts/agent-accounts-link';
import { twoAccounts } from '@/shared/lib/agent-accounts/agent-accounts.fixture';
import { planUsePreference } from '@/shared/lib/preferences/plan-use-preference';
import { computerPanel, usagePanel } from '@/shared/lib/work-status/bar-panels';
import type { ComputerLine, ThisComputer } from '@/shared/lib/work-status/this-computer';
import type { WorkInTheBar } from '@/shared/lib/work-status/work-in-the-bar';
import { type AnswerOf, invokeOf } from '@/tests/helpers/fake-operations';
import { waitFor } from '@/tests/helpers/wait-for';
import en from '../../../../messages/en.json';

const told = vi.hoisted(() => ({ computer: 'reading' as unknown, work: null as unknown, isLoadOn: true, accounts: [] as unknown[] }));
const native = vi.hoisted(() => ({ invoke: (_command: string, _input?: unknown): Promise<unknown> => Promise.reject(new Error('nothing answers')) }));
vi.mock('@/shared/lib/work-status/this-computer', () => ({ useThisComputer: () => told.computer }));
vi.mock('@/shared/lib/work-status/work-in-the-bar', () => ({ useWorkInTheBar: () => told.work }));
vi.mock('@/shared/lib/preferences/work-status-preferences', async (original) => ({ ...(await original<object>()), useLoadReadEnabled: () => told.isLoadOn }));
vi.mock('@/shared/lib/agent-accounts/tauri-agent-accounts-link', () => ({ agentAccountsLink: { list: async () => ({ is: 'done', value: { accounts: told.accounts, chosen: null } }), whoIsSignedIn: async () => null, rename: async () => ({ is: 'done', value: null }) } }));
vi.mock('@tauri-apps/api/core', async (original) => ({ ...(await original<object>()), isTauri: () => true, invoke: (command: string, input?: unknown) => native.invoke(command, input) }));
vi.mock('@/shared/lib/agent-chat/agent-runtimes', async (original) => ({ ...(await original<object>()), detectAgentRuntimes: async () => [{ id: 'codex-acp', cliPath: '/bin/codex' }] }));

import { StatusBar } from './StatusBar';

type CodexAnswer = AnswerOf<'codex_plan_use'>;
const codex = vi.fn<(input: { asks: boolean }) => CodexAnswer | Promise<CodexAnswer>>();
native.invoke = invokeOf({ codex_plan_use: codex });

const calm: ComputerLine = { cpuPercent: 14, cpuCores: 2.5, coreCount: 18, memoryPercent: 48, memoryUsedGb: 31, memoryTotalGb: 64, memoryUsedBytes: 31 * 1024 ** 3, memoryTotalBytes: 64 * 1024 ** 3, isMemoryShort: false, ports: 10 };
const tell = (computer: ThisComputer, work: WorkInTheBar | null = null) => Object.assign(told, { computer, work });

const figures = (percent: number): AccountUsage => ({ is: 'figures', fiveHour: { percent, resetsAt: Date.now() + 3_600_000 }, weekly: null, readAt: Date.now() });
const [terminal, work] = twoAccounts.accounts as [AccountRow, AccountRow];

function draw() {
  const presses = { onComputer: vi.fn(), onTrees: vi.fn(), onManageAccounts: vi.fn() };
  render(<IntlProvider locale="en" messages={en}><StatusBar isComputerOpen={false} isOnComputer={false} isOnTrees={false} {...presses} /></IntlProvider>);
  return presses;
}

beforeEach(() => {
  Object.assign(told, { computer: 'reading', work: null, isLoadOn: true, accounts: [] });
  codex.mockReset().mockReturnValue(null);
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)');
});
afterEach(() => {
  cleanup();
  usagePanel.close();
  computerPanel.close();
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

it('names in the line only accounts with figures, the one of new tasks first', async () => {
  told.accounts = [
    { ...work, usage: figures(91.4) },
    { ...terminal, usage: figures(43) },
    { ...work, id: 'left', name: 'Left', isSignedOut: true, usage: figures(12) },
    { ...work, id: 'gone', name: 'Gone', folderIsThere: false, usage: figures(12) },
  ];
  draw();
  const usage = await screen.findByTestId('status-bar-usage');
  expect([...usage.querySelectorAll('[data-account]')].map((each) => each.getAttribute('data-account'))).toEqual(['computer']);
  // A narrow window names one; the other is counted, and told in the words of the press.
  expect(usage).toHaveTextContent('+1');
  expect(usage.getAttribute('aria-label')).toMatch(/43%.*Work, 5-hour 91%/);
  expect(usage.getAttribute('aria-label')).not.toMatch(/Left|Gone/);
});

it('calls an account nobody named by its address', async () => {
  told.accounts = [{ ...terminal, name: null, address: 'sam@x', usage: figures(43) }, { ...work, usage: { is: 'afterAnswer' } }];
  draw();
  fireEvent.click(await screen.findByTestId('status-bar-usage'));
  const row = screen.getByTestId('usage-panel').querySelector('[data-account="computer"]');
  expect(row).toHaveTextContent('sam@x');
  expect(row).not.toHaveTextContent(en.statusBar.terminalAccount);
});

it('raises what each account has left over the screen, and leads to the accounts only by its own press', async () => {
  told.accounts = [
    { ...work, id: 'old', usage: { is: 'figures', fiveHour: null, weekly: { percent: 88, resetsAt: Date.now() + 86_400_000 }, readAt: Date.now() - 2 * 3_600_000 } },
    { ...terminal, usage: figures(91.4) },
    { ...work, id: 'new', name: 'New', usage: { is: 'afterAnswer' } },
    { ...work, id: 'left', name: 'Left', isSignedOut: true, usage: figures(12) },
  ];
  const { onManageAccounts } = draw();
  const line = await screen.findByTestId('status-bar-usage');
  expect(line).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(line);
  const panel = screen.getByRole('dialog', { name: en.statusBar.usagePanel });
  expect(line).toHaveAttribute('aria-expanded', 'true');
  const rowOf = (id: string) => panel.querySelector(`[data-account="${id}"]`);
  expect(panel.querySelector('[data-account]')).toBe(rowOf('computer'));
  expect(rowOf('computer')).toHaveTextContent(/For new tasks5-hour91% usedresets in 1 h/);
  // Hours old, so it says when it was read and asks for nothing.
  expect(rowOf('old')).toHaveTextContent(/Weekly88% usedas of/);
  expect(rowOf('new')).toHaveTextContent(en.statusBar.noFigure);
  expect(rowOf('left')).toHaveTextContent(en.statusBar.signedOut);
  expect(rowOf('left')).not.toHaveTextContent('12%');
  expect(panel).toHaveTextContent(en.statusBar.figureComes);
  expect(onManageAccounts).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('usage-manage-accounts'));
  expect(onManageAccounts).toHaveBeenCalledOnce();
  expect(line).toHaveAttribute('aria-expanded', 'false');
});

it('takes the panel away on Escape, a press beside it and the other panel, and gives the keyboard back', async () => {
  told.accounts = [{ ...terminal, usage: figures(43) }];
  draw();
  const line = await screen.findByTestId('status-bar-usage');
  const isUp = () => line.getAttribute('aria-expanded') === 'true';
  const press = () => fireEvent.click(line);
  press();
  expect(screen.getByTestId('usage-panel')).toHaveFocus();
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  expect([isUp(), document.activeElement === line]).toEqual([false, true]);
  press();
  fireEvent.pointerDown(document.body);
  expect(isUp()).toBe(false);
  press();
  act(() => computerPanel.open());
  expect([isUp(), computerPanel.isOpen()]).toEqual([false, true]);
  press();
  expect([isUp(), computerPanel.isOpen()]).toEqual([true, false]);
});

it("calls the terminal's account by its address until it is given a name", async () => {
  told.accounts = [{ ...terminal, usage: figures(43) }, { ...work, usage: figures(91.4) }];
  draw();
  const usage = await screen.findByTestId('status-bar-usage');
  expect(usage).toHaveTextContent('sam@home.example');
  told.accounts = [{ ...terminal, name: 'Home', usage: figures(43) }, { ...work, usage: figures(91.4) }];
  const { result } = renderHook(() => useAgentAccounts());
  await waitFor(() => expect(result.current?.list.is).toBe('read'));
  act(() => result.current!.rename('computer', 'Home'));
  await waitFor(() => expect(usage).toHaveTextContent('Home'));
  expect(usage).not.toHaveTextContent('Terminal account');
});

it('says what brings the first figure, and shows whose it is', async () => {
  told.accounts = [{ ...terminal, usage: { is: 'afterAnswer' } }, { ...work, isSignedOut: true }];
  draw();
  const line = await screen.findByTestId('status-bar-usage');
  expect(line).toHaveTextContent(en.statusBar.usageAfterWork);
  fireEvent.click(line);
  expect(screen.getByTestId('usage-panel')).toHaveTextContent(en.statusBar.noFigure);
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
  const presses = { onComputer: vi.fn(), onTrees: vi.fn(), onManageAccounts: vi.fn() };
  render(<IntlProvider locale="en" messages={en}><StatusBar isComputerOpen={false} isOnComputer isOnTrees={false} {...presses} /></IntlProvider>);
  const button = screen.getByTestId('work-computer');
  expect(button).toHaveAttribute('aria-current', 'page');
  expect(button).not.toHaveAttribute('aria-expanded');
  expect(button).not.toHaveAttribute('aria-haspopup');
});

it('asks Codex only while the panel is up and the reading is on, and names each limit as long as it lasts', async () => {
  told.accounts = [{ ...terminal, usage: figures(43) }];
  const at = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();
  const use: CodexAnswer = { readAt: at(0), limits: [{ percent: 88, lasts: { kind: 'hours', count: 5 }, resetsAt: at(1) }, { percent: 12, lasts: { kind: 'days', count: 30 }, resetsAt: null }, { percent: 99, lasts: { kind: 'week' }, resetsAt: at(-1) }] };
  let answer: (reply: CodexAnswer) => void = () => undefined;
  codex.mockImplementation(({ asks }) => (asks ? new Promise((done) => { answer = done; }) : null));
  draw();
  const line = await screen.findByTestId('status-bar-usage');
  expect(codex).not.toHaveBeenCalled();
  fireEvent.click(line);
  const codexRow = () => screen.getByTestId('usage-panel').querySelector('[data-account="codex"]');
  await waitFor(() => expect(codexRow()).not.toBeNull());
  const row = codexRow()!;
  await waitFor(() => expect(codex).toHaveBeenLastCalledWith({ asks: true }));
  expect(row).toHaveTextContent(en.statusBar.askingCodex);
  await act(async () => answer(use));
  expect(row).toHaveTextContent(/Codex5-hour88% usedresets in 1 h.*30-day12% used$/);
  expect(row).not.toHaveTextContent('99%');
  cleanup();
  usagePanel.close();
  codex.mockClear();
  planUsePreference.write(false);
  draw();
  fireEvent.click(await screen.findByTestId('status-bar-usage'));
  expect(codex).not.toHaveBeenCalled();
  expect(screen.getByTestId('usage-panel').querySelector('[data-account="codex"]')).toBeNull();
  planUsePreference.write(true);
});

it('says that Codex told no figure where it answered with none', async () => {
  told.accounts = [{ ...terminal, usage: figures(43) }];
  draw();
  fireEvent.click(await screen.findByTestId('status-bar-usage'));
  await waitFor(() => expect(screen.getByTestId('usage-panel').querySelector('[data-account="codex"]')).toHaveTextContent(en.statusBar.notGiven));
});

it('asks Codex nothing once the panel is closed, also where it closed before the last figures were read', async () => {
  told.accounts = [{ ...terminal, usage: figures(43) }];
  let readLast: (reply: CodexAnswer) => void = () => undefined;
  codex.mockImplementation(() => new Promise((done) => { readLast = done; }));
  draw();
  fireEvent.click(await screen.findByTestId('status-bar-usage'));
  await waitFor(() => expect(codex).toHaveBeenCalledWith({ asks: false }));
  act(() => usagePanel.close());
  await act(async () => readLast(null));
  expect(codex).not.toHaveBeenCalledWith({ asks: true });
});
