import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { AgentSessionRow, WorktreeRow } from '@/shared/lib/work-status/tauri-work-status';

import en from '../../../../messages/en.json';

/**
 * Agents: Needs input (every row For you listed) above Working (the worktrees an agent is in now),
 * with the worktrees no agent is in folded into one line.
 */

const NOW_S = 1_795_260_000;
const env = vi.hoisted(() => ({ read: null as unknown, activity: new Map(), sessions: [] as AgentSessionRow[] }));
vi.mock('@/entities/vault-session', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useLocalVaultState: () => ({ status: 'loaded', handle: {}, restoreAttempted: true }),
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getTauriVaultRootPath: () => '/work/shop',
}));
vi.mock('@/shared/lib/work-status/tauri-work-status', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  isWorkStatusAvailable: () => true,
}));
vi.mock('@/shared/lib/preferences/work-status-preferences', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useSessionListReadEnabled: () => false,
  useSessionNamesEnabled: () => false,
  useFilePulseEnabled: () => false,
  useLoadReadEnabled: () => false,
}));
vi.mock('@/shared/lib/work-status/use-agent-sessions', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useAgentSessions: () => ({ rows: env.sessions, status: env.sessions.length > 0 ? 'read' : 'off', readAtMs: NOW_S * 1000 }),
}));
vi.mock('@/shared/lib/work-status/tauri-cleanup', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  isCleanupAvailable: () => true,
}));
vi.mock('../model/use-work-status', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useWorkStatus: () => env.read,
}));
vi.mock('../model/use-worktree-activity', () => ({ useWorktreeActivity: () => env.activity }));
vi.mock('../model/use-merged-today', async (importOriginal) => ({ ...(await importOriginal<object>()), useMergedToday: () => null }));
vi.mock('@/features/harness-report', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useHarnessRepository: () => null,
}));
vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));
// jsdom has no Web Animations: under reduced motion the rooms are placed without one.
vi.mock('@/shared/lib/render-timing/use-prefers-reduced-motion', () => ({ usePrefersReducedMotion: () => true }));

import { WorkStatusPage } from './WorkStatusPage';

function row(id: string, patch: Partial<WorktreeRow> = {}): WorktreeRow {
  return {
    id,
    path: `/work/shop/.claude/worktrees/${id}`,
    branch: `feat/${id}`,
    head: 'abc',
    mainCheckout: false,
    missing: false,
    standing: 'ahead',
    ahead: 2,
    lastCommitAt: NOW_S - 600,
    lastCommitAuthor: 'stark',
    lock: null,
    acpPid: null,
    agentProcesses: [],
    ...patch,
  };
}
const lock = (state: 'live' | 'stale', pid: number) => ({ state, tool: 'claudeCode' as const, agentId: `a${pid}`, pid, sessionStartedAt: NOW_S - 3600, lockedAt: (NOW_S - 1800) * 1000 });

async function openAgents() {
  render(
    <IntlProvider locale="en" messages={en} timeZone="UTC">
      <WorkStatusPage />
    </IntlProvider>,
  );
  await act(async () => {});
}

const roomKeys = () => screen.queryAllByTestId('work-room').map((room) => room.dataset.roomKey).sort();

beforeEach(() => {
  window.localStorage.clear();
  env.sessions = [];
  // Under reduced motion a room that comes in only fades; jsdom has no animation to play.
  Element.prototype.animate ??= () => ({ cancel() {} }) as unknown as Animation;
  const worktrees = [
    row('main', { mainCheckout: true, standing: 'base', branch: 'main', ahead: 0 }),
    row('waits', { lock: lock('live', 101) }),
    row('ended', { lock: lock('stale', 102) }),
    row('idle', { lastCommitAt: NOW_S - 600 }),
  ];
  // One answer per test, as the read hook holds it: a new object each render would be a new read.
  env.read = { snapshot: { status: 'ready', root: '/work/shop', repository: 'shop', host: null, baseBranch: 'main', worktrees }, failed: false, readAtMs: NOW_S * 1000 };
});
afterEach(cleanup);

it('holds no Needs input group: what waits for the person has its own tile', async () => {
  await openAgents();
  expect(screen.queryByTestId('for-you')).toBeNull();
  expect(screen.queryByRole('heading', { name: en.navRail.forYou })).toBeNull();
  expect(screen.queryByText(en.forYou.calm)).toBeNull();
});

it('draws only the worktrees an agent is in; an ended session and an idle worktree fold into one line', async () => {
  await openAgents();
  expect(roomKeys()).toEqual(['waits']);
  const folded = screen.getByTestId('agents-without-agent');
  expect(folded).toHaveTextContent('Worktrees without an agent (2)');
  expect(folded).toHaveAttribute('aria-expanded', 'false');

  fireEvent.click(folded);
  await act(async () => {});
  expect(roomKeys()).toEqual(['ended', 'idle', 'waits']);
});

it('keeps the header and the folded line when no worktree has an agent', async () => {
  const read = env.read as { snapshot: { worktrees: { id: string }[] } };
  env.read = { ...read, snapshot: { ...read.snapshot, worktrees: read.snapshot.worktrees.filter((worktree) => worktree.id !== 'waits') } };
  await openAgents();
  expect(roomKeys()).toEqual([]);
  expect(screen.getByTestId('work-status-arrange')).toBeInTheDocument();
  expect(screen.getByTestId('agents-without-agent')).toHaveTextContent('Worktrees without an agent (2)');
});

it('points every wait at Needs input: the header names it in that tile\'s words and the card\'s state opens it', async () => {
  const read = env.read as { snapshot: { worktrees: WorktreeRow[] } };
  const worktrees = read.snapshot.worktrees.map((worktree) => (worktree.id === 'waits' ? { ...worktree, agentProcesses: [{ pid: 101, tool: 'claudeCode' as const, startedAt: NOW_S - 3600 }] } : worktree));
  env.read = { ...read, snapshot: { ...read.snapshot, worktrees } };
  env.sessions = [{ worktreeId: 'waits', pid: 101, state: 'waitingApproval' }];
  await openAgents();
  const header = screen.getByTestId('work-status-alert-waiting');
  expect(header).toHaveTextContent('1 needs input');
  expect(header).toHaveAttribute('href', '/for-you/');
  // A wait younger than a minute reads as Needs input says it, not "0 min".
  expect(screen.getByTestId('work-status-waiting-oldest')).toHaveTextContent(/longest under a minute$/);
  const room = screen.getAllByTestId('work-room').find((element) => element.dataset.roomKey === 'waits')!;
  const state = within(room).getByTestId('work-room-wait');
  expect(state).toHaveTextContent(en.workStatus.room.waitingApproval);
  expect(state).toHaveAttribute('href', '/for-you/');
});

it('folds the worktrees without an agent right under the cards, naming the merged ones Clean up merged would take', async () => {
  const read = env.read as { snapshot: { worktrees: WorktreeRow[] } };
  const worktrees = [...read.snapshot.worktrees.filter((worktree) => worktree.id !== 'ended'), row('shipped', { standing: 'merged', ahead: 0 })];
  env.read = { ...read, snapshot: { ...read.snapshot, worktrees } };
  await openAgents();
  const folded = screen.getByTestId('agents-without-agent');
  expect(folded).toHaveTextContent('Worktrees without an agent (2) · 1 merged into main');
  // In the page flow under the rooms, not docked to the window's bottom edge below the building.
  expect(within(screen.getByTestId('work-building-viewport')).getByTestId('agents-without-agent')).toBe(folded);
  // Cleanup stays the header's one action; the line adds none.
  expect(screen.getAllByRole('button', { name: en.workStatus.cleanup.button })).toHaveLength(1);
  expect(folded.parentElement!.querySelectorAll('button')).toHaveLength(1);

  // The line keeps its place under the cards, and what it opens comes below it, under no heading of its own.
  const placeOfLine = () => screen.getByTestId('work-building-foot').style.transform;
  const before = placeOfLine();
  fireEvent.click(folded);
  await act(async () => {});
  expect(within(screen.getByTestId('work-building')).getByText('Merged into main')).toBeInTheDocument();
  expect(placeOfLine()).toBe(before);
  const top = (element: HTMLElement) => Number(/translate\([-\d.]+px, ([-\d.]+)px\)/.exec(element.style.transform)?.[1]);
  const below = [...screen.getAllByTestId('work-room').filter((room) => room.dataset.roomSize === 'mini'), document.getElementById('work-room-shelf')!];
  expect(below.length).toBeGreaterThan(1);
  for (const element of below) expect(top(element)).toBeGreaterThan(top(screen.getByTestId('work-building-foot')));
  expect(screen.queryByTestId('work-floor-heading')).toBeNull();
});
