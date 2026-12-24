import { fireEvent, render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, expect, it, vi } from 'vitest';

import type { PortRow, WorktreeActivity, WorktreeRow } from '@/shared/lib/work-status/tauri-work-status';

import en from '../../../../../messages/en.json';
import type { Monitor } from '../../model/monitor-view';
import { FIXTURE_NOW_MS, monitorOf } from '../../model/monitor.fixture';
import { LOAD_PENDING } from '../../model/use-worktree-load';

const detect = vi.hoisted(() => vi.fn());
vi.mock('@/shared/lib/agent-chat/tauri-acp', async original => ({ ...(await original<object>()), detectAcpRuntimes: detect }));
vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));

const { SessionsTab } = await import('./SessionsTab');

const words = en.workStatus;
const COMMITTED_S = FIXTURE_NOW_MS / 1000 - 26 * 3600;
const found = (...ids: string[]) => ['claude-acp', 'codex-acp', 'gemini'].map(id => ({ id, cliPath: ids.includes(id) ? `/bin/${id}` : null }));
const main: WorktreeRow = {
  id: 'main', path: '/Users/me/dev/shop', branch: 'main', head: 'abc', mainCheckout: true, missing: false, standing: 'base', ahead: 0,
  lastCommitAt: COMMITTED_S, lastCommitAuthor: null, lock: null, acpAgents: [], agentProcesses: [],
};
const read = (patch: Partial<WorktreeActivity> = {}): WorktreeActivity => ({
  stamp: 's', commits: [{ hash: 'a', subject: 'feat: read coupons', at: COMMITTED_S }], onBase: true, uncommitted: 0, latestFile: null, files: [], removedFiles: [], readAtMs: 0, behind: 0, unpushed: 0, committedFiles: [], committedCount: 0, whole: true, ...patch,
});
const port = (first: number, patch: Partial<PortRow> = {}): PortRow => ({ ports: [first], holder: { kind: 'outside' }, tool: 'node', name: null, script: null, processes: 1, folder: [], startedAt: null, memoryBytes: null, stopPid: null, ...patch });
const withPorts = (ports: PortRow[] | null): Monitor['load'] => ({ ...LOAD_PENDING, status: 'read', sample: { status: 'read', sessions: {}, mac: null, ports, outsidePrograms: null } });

const open = (patch: Partial<Monitor> = {}) => render(
  <IntlProvider locale="en" messages={en}>
    <SessionsTab monitor={monitorOf({
      sessions: [], board: { groups: [], counts: { agents: 0, subagents: 0, worktrees: 0 } },
      root: main.path, worktrees: [main], activity: new Map([['main', read()]]), load: withPorts([]), ...patch,
    })} />
  </IntlProvider>,
);
const lead = async () => screen.findByTestId('monitor-nobody-lead');

beforeEach(() => {
  detect.mockReset();
  detect.mockResolvedValue(found('claude-acp', 'codex-acp'));
});

it('says no agent works, gives the command that starts one, and what the last commit was', async () => {
  open();
  expect(await lead()).toHaveTextContent(words.idle.title);
  expect(screen.getByTestId('monitor-start-command')).toHaveAttribute('title', 'cd ~/dev/shop && claude');
  expect(screen.getByTestId('monitor-last-commit')).toHaveTextContent('Last commit 26 h ago' + 'feat: read coupons');
  expect(screen.getByTestId('monitor-nothing-left')).toHaveTextContent(words.idle.nothing);
  expect(screen.queryByTestId('monitor-session-list')).toBeNull();
});

it.each([
  ['refused', words.idle.unreadBody],
  ['late', words.idle.unreadBody],
  ['failed', words.idle.unreadBody],
  ['stopped', words.idle.stoppedBody],
] as const)('says the agents were not read, never that none works, while the processes are unknown: %s', async (processesUnread, body) => {
  open({ processesUnread, sessionList: 'pending' });
  expect(await lead()).toHaveTextContent(words.idle.unreadTitle + body);
  expect(screen.queryByText(words.idle.title)).toBeNull();
  expect(screen.queryByTestId('monitor-start-command')).toBeNull();
});

it('claims only the agents it reads when another one is on this computer', async () => {
  detect.mockResolvedValue(found('codex-acp', 'gemini'));
  open({ sessionList: 'noSession' });
  expect(await lead()).toHaveTextContent(words.idle.titleOfRead + words.idle.bodyOfRead);
  expect(screen.getByTestId('monitor-start-command')).toHaveAttribute('title', 'cd ~/dev/shop && codex');
});

it('leads to setting an agent up when there is none', async () => {
  detect.mockResolvedValue(found());
  open({ sessionList: 'notFound' });
  expect(await lead()).toHaveTextContent(words.noAgentHere.title);
  expect(screen.getByTestId('monitor-set-up-agent')).toBeInTheDocument();
});

it.each([
  ['off', words.idle.offTitle, 'monitor-turn-on-list'],
  ['timedOut', words.idle.unreadTitle, 'monitor-read-list-again'],
] as const)('never says nobody works while the session list is %s', async (sessionList, title, press) => {
  open({ sessionList });
  expect(await lead()).toHaveTextContent(title);
  expect(within(screen.getByTestId('monitor-nobody-lead')).getByRole('button')).toBe(screen.getByTestId(press));
});

it('lists what is left: eight files and a count, the other worktrees in a line, and the servers no session holds', async () => {
  const openTab = vi.fn();
  open({
    worktrees: [main, { ...main, id: 'b', branch: 'feat/b', mainCheckout: false }],
    activity: new Map([
      ['main', read({ uncommitted: 143, files: Array.from({ length: 12 }, (_, at) => ({ path: `src/${at}.ts`, changedAt: 1, isNew: false })) })],
      ['b', read({ uncommitted: 2 })],
    ]),
    load: withPorts([port(3000, { ports: [3000, 3001, 3002], script: 'vite.js', folder: ['shop'] }), port(11434, { name: 'Sample Models', tool: 'other' })]),
    go: { openTab, select: vi.fn(), setTimeline: vi.fn() },
  });
  const files = await screen.findByTestId('monitor-files-left');
  expect(within(files).getAllByTestId('monitor-file-left')).toHaveLength(8);
  expect(files).toHaveTextContent('143');
  expect(files).toHaveTextContent('+135 more');
  fireEvent.click(within(files).getByRole('button', { name: 'feat/b 2 files' }));
  expect(openTab).toHaveBeenCalledWith('worktrees');
  expect(screen.getAllByTestId('monitor-server-left').map(row => row.textContent)).toEqual([':3000 +2vite.jsshop']);
  fireEvent.click(screen.getByTestId('monitor-servers-in-resources'));
  expect(openTab).toHaveBeenLastCalledWith('resources');
});

it('offers no door to Git when the Git screen reads another repository, and says nothing of servers it did not read', async () => {
  open({ gitOpensHere: false, load: { ...LOAD_PENDING, status: 'off' } });
  await lead();
  expect(screen.getByTestId('monitor-nothing-left')).toHaveTextContent(words.idle.noFiles);
  open({ gitOpensHere: false, activity: new Map([['main', read({ uncommitted: 1, removedFiles: ['gone.ts'] })]]) });
  expect(await screen.findByTestId('monitor-file-left')).toHaveTextContent(/Deleted$/);
  expect(screen.getByTestId('monitor-file-name')).toHaveTextContent('gone.ts');
  expect(screen.queryByTestId('monitor-files-in-git')).toBeNull();
});

it('writes an untracked folder once, its own name after the folders that lead to it', async () => {
  open({ activity: new Map([['main', read({ uncommitted: 2, files: ['src/features/new-idea/', 'drafts/'].map(path => ({ path, changedAt: 1, isNew: true })) })]]) });
  const rows = await screen.findAllByTestId('monitor-file-left');
  expect(rows.map(row => [within(row).queryByTestId('monitor-file-folder')?.textContent, within(row).getByTestId('monitor-file-name').textContent])).toEqual([['src/features/', 'new-idea/'], [undefined, 'drafts/']]);
});
