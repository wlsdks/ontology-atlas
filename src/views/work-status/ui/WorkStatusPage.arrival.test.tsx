import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { arrivingSession } from '@/shared/lib/navigation/session-arrival';
import { startedTask } from '@/shared/lib/started-work/started-work.fixture';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';

import en from '../../../../messages/en.json';
import { addedProjects } from '../model/work/added-projects';
import { monitorOf, sessionOf } from '@/widgets/work-monitor/model/monitor.fixture';

const env = vi.hoisted(() => ({
  bindings: [] as Array<{ projectSlug: string; rootPath: string }>,
  /** Repositories whose first read has not ended. */
  unread: new Set<string>(),
  /** Those with a folder Atlas may not read. */
  ungranted: new Set<string>(),
  /** Has the page look at what was read again. */
  look: () => {},
}));
const HANDLE = {} as FileSystemDirectoryHandle;
const DOCS = [{ slug: 'shop', frontmatter: { kind: 'project' } }];
const VAULT = '/work/shop/atlas';

const taskOf = (id: string, repository: string, startedAt: number): StartedTask => ({ ...startedTask, id, title: id, repository, folder: `${repository}-worktrees/${id}`, startedAt, terminals: [] });
const TASKS = [taskOf('waiting', '/work/blog', 3), taskOf('pressed', '/work/blog', 2), taskOf('shop', '/work/shop', 1)];

vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));
vi.mock('@/entities/vault-session', () => ({
  useDataSourceMode: () => 'local',
  useLocalVaultState: () => ({ handle: HANDLE, status: 'loaded', restoreAttempted: true }),
  useLocalVault: () => ({ manifest: null }),
  heldFolderOf: () => null,
  useOpenFolderManifest: () => ({ docs: DOCS }),
  useConceptTitles: () => new Map(),
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (original) => ({ ...(await original<object>()), getTauriVaultRootPath: () => VAULT }));
vi.mock('@/shared/lib/work-status/tauri-work-status', async (original) => ({ ...(await original<object>()), isWorkStatusAvailable: () => true, setLoadRead: async () => undefined }));
vi.mock('@/entities/harness-conflicts', () => ({ useHarnessConflicts: () => ({ count: null }) }));
vi.mock('@/shared/lib/project-source/project-source-store', () => ({
  createVaultFileProjectSourceStore: () => {
    const read = async () => ({ status: 'ok', bindings: env.bindings, gone: [] });
    return { read, list: read };
  },
}));
vi.mock('@/shared/lib/navigation/use-replace-search', () => ({ useReplaceSearch: () => () => undefined }));
vi.mock('@/widgets/work-monitor/model/use-work-status', async () => {
  const { useReducer } = await import('react');
  return {
    useWorkStatus: (root: string | null) => {
      const [, look] = useReducer((count: number) => count + 1, 0);
      env.look = look;
      if (root === null || env.unread.has(root)) return { snapshot: null, failure: null, readAtMs: 0 };
      return { snapshot: { status: env.ungranted.has(root) ? 'ungranted' : 'ready', root }, failure: null, readAtMs: 0 };
    },
  };
});
/** One session waits for the person in each repository, so its task is what Work opens first there. */
vi.mock('@/widgets/work-monitor/model/use-monitor', () => ({
  useMonitor: ({ root }: { root: string }) => {
    const task = TASKS.find(({ repository }) => root.startsWith(repository));
    const ask = { kind: 'outside' as const, tool: 'claudeCode' as const, waitsFor: 'answer' as const, sinceMs: 0, folder: task?.folder ?? '', step: null, terminal: null, push: null };
    const session = sessionOf(1, { folder: ask.folder, state: 'waitingAnswer', ask: ask as never });
    return monitorOf({ root, reading: env.unread.has(root), sessions: [session], board: { groups: [{ key: 'needsYou', agents: [session.agent] }], counts: { agents: 1, subagents: 0, worktrees: 1 } } });
  },
}));
vi.mock('@/features/terminal', async (original) => ({ ...(await original<object>()), TerminalPane: () => null }));
vi.mock('./work/desk', async () => {
  const { quietFolders, quietProjectDesk } = await import('../model/work/project-desk.fixture');
  const { createWorkDesk } = await import('../model/work/work-desk');
  const { scriptedStartedWork } = await import('@/shared/lib/started-work/started-work.fixture');
  const link = scriptedStartedWork({ list: async () => ({ is: 'done', value: TASKS }), lost: async () => ({ is: 'done', value: [] }) });
  return { ...quietProjectDesk(), workDesk: createWorkDesk({ folders: quietFolders, link, open: () => ({ library: { cols: 1, rows: 1 }, focus: vi.fn(), close: vi.fn(), onEnter: vi.fn(), onReport: vi.fn(), onResizedText: () => () => undefined, onKeyTyped: () => () => undefined, status: () => ({ hasEnded: false }), onStatus: vi.fn() }), end: async () => undefined, runsProgram: async () => null, asksReport: () => false, writesTicket: () => false, now: () => 0, newId: () => 'box' }) };
});

const { WorkStatusPage } = await import('./WorkStatusPage');
const { workDesk } = await import('./work/desk');

const mount = () => render(<IntlProvider locale="en" messages={en}><WorkStatusPage search={{}} /></IntlProvider>);
const press = (task: string, repository: string, isOfOpenFolder = false) => act(async () => arrivingSession.write({ task, repository, isOfOpenFolder }));
const isOpen = (task: string) => waitFor(() => expect(screen.getByTestId('work-task')).toHaveAttribute('data-task', task));

beforeEach(async () => {
  env.bindings = [{ projectSlug: 'shop', rootPath: '/work/shop' }];
  env.unread.clear();
  env.ungranted.clear();
  await workDesk.refresh();
});
afterEach(() => {
  cleanup();
  arrivingSession.write(null);
  localStorage.clear();
});

it('opens a task of another repository there, though another task waits longer in it', async () => {
  mount();
  await isOpen('shop');
  await press('pressed', '/work/blog');
  await isOpen('pressed');
  expect(arrivingSession.read()).toBeNull();
});

it('holds the press until the other repository was read, however its folder is first shown', async () => {
  env.ungranted.add('/work/shop');
  env.unread.add('/work/blog');
  mount();
  await isOpen('shop');
  await press('pressed', '/work/blog');
  expect(arrivingSession.read()).toMatchObject({ task: 'pressed' });
  env.unread.clear();
  act(() => env.look());
  await isOpen('pressed');
  expect(arrivingSession.read()).toBeNull();
});

it('uses it up where the open folder is read by itself, whose path is not that of the repository', async () => {
  env.bindings = [];
  mount();
  await isOpen('shop');
  await press('pressed', '/work/shop', true);
  await isOpen('pressed');
  expect(arrivingSession.read()).toBeNull();
});

it('keeps the open folder among the projects, and a new task for it, while the work of another is on show', async () => {
  const openProjects = () => screen.getAllByTestId('work-project-row').map((row) => row.title);
  addedProjects.add('/work/blog');
  mount();
  await isOpen('shop');
  const before = openProjects();
  expect(before).toHaveLength(2);
  await press('pressed', '/work/blog');
  await isOpen('pressed');
  expect(openProjects()).toEqual(before);
  expect(screen.getAllByTestId('work-project-new')).toHaveLength(2);
});
