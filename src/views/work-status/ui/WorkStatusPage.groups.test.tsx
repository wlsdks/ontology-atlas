import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { WorktreeRow } from '@/shared/lib/work-status/tauri-work-status';
import { NeedsInputView } from '@/views/for-you/ui/NeedsInputView';
import type { ForYouSourceReads } from '@/views/for-you/model/use-for-you-sources';

import en from '../../../../messages/en.json';

/**
 * Agents: Needs input (every row For you listed) above Working (the worktrees an agent is in now),
 * with the worktrees no agent is in folded into one line.
 */

const NOW_S = 1_795_260_000;
const env = vi.hoisted(() => ({ read: null as unknown, activity: new Map() }));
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

/** A Claude Code session waiting for permission, and a decision a document waits on. */
const waiting: ForYouSourceReads = {
  asks: [],
  sessions: { status: 'ready', rows: [{ kind: 'session', worktreeId: 'waits', worktree: 'waits', state: 'approval', firstSeenMs: NOW_S * 1000 - 60_000 }] },
  vault: { status: 'ready', rows: [{ kind: 'question', slug: 'capabilities/cache', line: 3, statement: 'Is the cache shared?', name: 'Cache', domain: null }] },
  harness: { status: 'ready', rows: [] },
};

async function openAgents(reads: ForYouSourceReads, onOpen = vi.fn()) {
  render(
    <IntlProvider locale="en" messages={en} timeZone="UTC">
      <WorkStatusPage needsInput={<NeedsInputView state="ready" reads={reads} nowMs={NOW_S * 1000} onOpen={onOpen} />} />
    </IntlProvider>,
  );
  await act(async () => {});
  return onOpen;
}

const roomKeys = () => screen.queryAllByTestId('work-room').map((room) => room.dataset.roomKey).sort();

beforeEach(() => {
  window.localStorage.clear();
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

it('puts both waiting rows under Needs input, above Working, and opens a row where it is decided', async () => {
  const onOpen = await openAgents(waiting);
  const [needsInput, working] = screen.getAllByRole('heading', { level: 2 });
  expect(needsInput).toHaveTextContent(en.workStatus.group.needsInput);
  expect(working).toHaveTextContent(en.workStatus.group.working);
  expect(needsInput.compareDocumentPosition(working) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

  const group = screen.getByTestId('for-you');
  expect(group).toHaveAttribute('id', 'needs-input');
  expect(within(group).getAllByTestId('for-you-row').map((item) => item.dataset.rowKind)).toEqual(['session', 'question']);
  fireEvent.keyDown(within(group).getAllByTestId('for-you-row')[1]!, { key: 'Enter' });
  expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ kind: 'question', slug: 'capabilities/cache' }));
});

it('draws only the worktrees an agent is in under Working; an ended session and an idle worktree fold into one line', async () => {
  await openAgents(waiting);
  expect(roomKeys()).toEqual(['waits']);
  const folded = screen.getByTestId('agents-without-agent');
  expect(folded).toHaveTextContent('Worktrees without an agent (2)');
  expect(folded).toHaveAttribute('aria-expanded', 'false');

  fireEvent.click(folded);
  await act(async () => {});
  expect(roomKeys()).toEqual(['ended', 'idle', 'waits']);
});

it("says nothing waits with For you's calm sentence while Working still shows its worktrees", async () => {
  await openAgents({ ...waiting, sessions: { status: 'ready', rows: [] }, vault: { status: 'ready', rows: [] } });
  expect(screen.getByTestId('for-you-calm')).toHaveTextContent(en.forYou.calm);
  expect(roomKeys()).toEqual(['waits']);
});
