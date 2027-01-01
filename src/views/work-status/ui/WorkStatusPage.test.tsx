import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps, ReactNode } from 'react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { arrivingSession } from '@/shared/lib/navigation/session-arrival';
import { waitFor } from '@/tests/helpers/wait-for';

import en from '../../../../messages/en.json';

const env = vi.hoisted(() => ({
  bindings: [] as Array<{ projectSlug: string; rootPath: string }>,
  gone: [] as Array<{ projectSlug: string; rootPath: string }>,
  /** The folder the page last asked to read. */
  root: undefined as string | null | undefined,
  status: 'git-missing',
  stage: null as { goneProject: string | null; ungrantedRoot?: string; newerGrants?: boolean } | null,
  /** The folder open in the window. */
  vaultRoot: '/work/shop/atlas' as string | null,
  /** The repositories works were started in before, the first one first; `null` while nobody has answered. */
  worked: [] as string[] | null,
  /** The page's one read has not ended in time. */
  isLate: false,
  /** What reads the agents ended, with a board still held. */
  isStopped: false,
  /** When the board on screen was read, if a later read was late. */
  heldAtMs: null as number | null,
  /** What Rust was told of load, in order. */
  loadTold: [] as boolean[],
  /** The address the page last went to. */
  went: null as object | null,
  /** Tasks started before stand on Work. */
  hasTasks: false,
  /** Linux reads no load, Windows no program. */
  system: 'macos' as 'macos' | 'linux' | 'windows',
  /** Every repository whose branches the page asked to compare. */
  compared: [] as string[],
}));
const HANDLE = {} as FileSystemDirectoryHandle;
const DOCS = [{ slug: 'shop', frontmatter: { kind: 'project' } }];

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useNavigate: () => ({ search }: { search: (previous: object) => object }) => void (env.went = search({ view: 'resources' })),
}));
vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));
vi.mock('@/entities/vault-session', () => ({
  useDataSourceMode: () => 'local',
  useLocalVaultState: () => ({ handle: HANDLE, status: 'loaded', restoreAttempted: true }),
  useLocalVault: () => ({ manifest: null }),
  heldFolderOf: () => null,
  useOpenFolderManifest: () => ({ docs: DOCS }),
  useConceptTitles: () => new Map(),
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime')>()),
  getTauriVaultRootPath: () => env.vaultRoot,
}));
vi.mock('@/shared/lib/started-work/tauri-started-work-link', async (importOriginal) => {
  const { startedTask } = await import('@/shared/lib/started-work/started-work.fixture');
  const list = () => (env.worked === null ? new Promise(() => undefined) : Promise.resolve({ is: 'done', value: env.worked.map((repository, at) => ({ ...startedTask, repository, startedAt: at + 1 })).reverse() }));
  return { ...(await importOriginal<object>()), startedWorkLink: { list } };
});
vi.mock('@/shared/lib/work-status/tauri-work-status', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/work-status/tauri-work-status')>()),
  isWorkStatusAvailable: () => true,
  setLoadRead: async (on: boolean) => void env.loadTold.push(on),
}));
vi.mock('@/entities/harness-conflicts', () => ({
  useHarnessConflicts: (repository: string | null) => {
    if (repository !== null) env.compared.push(repository);
    return { count: null };
  },
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-project-source', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pickTauriSourceDirectory: async () => '/work/other',
}));
vi.mock('@/shared/lib/project-source/project-source-store', () => ({
  createVaultFileProjectSourceStore: () => {
    const read = async () => ({ status: 'ok', bindings: env.bindings, gone: env.gone });
    return { read, list: read };
  },
}));
vi.mock('@/shared/lib/navigation/use-replace-search', () => ({ useReplaceSearch: () => () => undefined }));
vi.mock('@/widgets/work-monitor/model/use-work-status', () => ({
  useWorkStatus: (root: string | null) => {
    env.root = root;
    // A read that ends on a stage, so no tab is drawn: the folder asked for is what counts here.
    if (env.heldAtMs !== null) return { snapshot: { status: 'ready', root, repository: 'shop', host: null, baseBranch: 'main', agentProcessesRead: env.system === 'windows' ? { kind: 'unknown', why: 'no-source' } : { kind: 'known' }, loadRead: env.system === 'macos' ? { kind: 'known' } : { kind: 'unknown', why: 'no-source' }, whole: true, worktrees: [] }, failure: env.isStopped ? 'stopped' : 'late', readAtMs: env.heldAtMs };
    if (env.isLate) return { snapshot: null, failure: 'late', readAtMs: 0 };
    return { snapshot: root === null ? null : { status: env.status, root }, failure: null, readAtMs: null };
  },
}));
vi.mock('./WorkshopPreviewStage', () => ({
  WorkshopPreviewStage: (props: { goneProject: string | null; ungrantedRoot?: string; newerGrants?: boolean }) => {
    env.stage = props;
    return <div data-testid="stage" />;
  },
}));
// Work's own screen has its tests; here only what it is handed counts.
vi.mock('./work/WorkScreen', () => ({
  default: ({ unusable, notice, onChooseFolder, monitor, isInGit }: { isInGit?: boolean; unusable?: { withoutTasks: ReactNode }; notice: ReactNode; onChooseFolder: () => void; monitor: { address: { tab: string } } }) =>
    unusable && !env.hasTasks ? unusable.withoutTasks : <div data-testid="work-screen" data-in-git={isInGit} data-place={monitor.address.tab}><button data-testid="work-status-choose" onClick={onChooseFolder} />{notice}</div>,
}));

const { noteCodeFolder } = await import('@/shared/lib/vault-folder/project-vault-dir');
const { WorkStatusPage } = await import('./WorkStatusPage');
const { lookAtGitAgain } = await import('@/shared/lib/open-vault/git-look');

const mount = (search: ComponentProps<typeof WorkStatusPage>['search'] = {}) => render(<IntlProvider locale="en" messages={en}><WorkStatusPage search={search} /></IntlProvider>);

describe('Monitor and the connected code folder', () => {
  beforeEach(() => {
    Object.assign(env, { vaultRoot: '/work/shop/atlas', worked: [], bindings: [], gone: [], root: undefined, status: 'git-missing', stage: null, isLate: false, isStopped: false, heldAtMs: null, loadTold: [], went: null, hasTasks: false, system: 'macos', compared: [] });
  });

  it('says a first read was late and offers to read again, not to choose the folder again', async () => {
    env.isLate = true;
    mount();
    const stage = await screen.findByTestId('work-status-stage');
    expect(stage).toHaveTextContent(en.workStatus.lateBody);
    expect(screen.getByTestId('work-status-read-again')).toBeInTheDocument();
    expect(stage.querySelector('[data-testid="work-status-choose"]')).toBeNull();
    // The way out of a folder on a disk that no longer answers.
    expect(screen.getByTestId('work-status-choose')).toHaveTextContent(en.codeFolder.chooseOtherCode);
  });

  it('names code without Git that was just opened, and does not ask for a folder again', async () => {
    Object.assign(env, { vaultRoot: '/work/loose', status: 'not-repository' });
    noteCodeFolder('/work/loose', 'beside');
    mount();
    expect(await screen.findByTestId('work-status-stage')).toHaveTextContent('loose is not a Git repository');
    expect(env.stage).toBeNull();
  });

  it('keeps a board whose later read was late, and says how old it is', async () => {
    env.heldAtMs = Date.now() - 5 * 60_000;
    mount();
    expect(await screen.findByTestId('work-status-board-age')).toHaveTextContent('read 5 min ago');
    expect(screen.queryByTestId('work-status-stage')).toBeNull();
    expect(screen.queryByTestId('work-status-stopped')).toBeNull();
  });

  it('says of a held board that Atlas has to be opened again once nothing reads its agents any more', async () => {
    Object.assign(env, { heldAtMs: Date.now() - 5 * 60_000, isStopped: true });
    mount();
    expect(await screen.findByTestId('work-status-stopped')).toHaveTextContent(en.workStatus.idle.stoppedBody);
    expect(screen.getByTestId('work-status-board-age')).toHaveTextContent('read 5 min ago');
  });

  it.each(['macos', 'linux', 'windows'] as const)('keeps one screen on %s, whatever is open beside its list', async (system) => {
    Object.assign(env, { heldAtMs: Date.now(), system });
    mount({ view: 'worktrees' });
    expect(await screen.findByTestId('work-screen')).toHaveAttribute('data-place', 'worktrees');
  });

  it.each([
    ['the open folder, with none connected', [], 'true'],
    ['a connected folder of the same repository', [{ projectSlug: 'shop', rootPath: '/work/shop', isOfOpenRepository: true }], 'true'],
    ['a connected folder of another repository', [{ projectSlug: 'shop', rootPath: '/work/till', isOfOpenRepository: false }], 'false'],
  ])('tells Work whether Git shows %s, and never of a folder chosen here', async (_, bindings, isInGit) => {
    Object.assign(env, { heldAtMs: Date.now(), bindings });
    mount();
    expect(await screen.findByTestId('work-screen')).toHaveAttribute('data-in-git', isInGit);
    fireEvent.click(screen.getByTestId('work-status-choose'));
    await waitFor(() => expect(env.root).toBe('/work/other'));
    expect(screen.getByTestId('work-screen')).toHaveAttribute('data-in-git', 'false');
  });

  it('compares branches for the worktrees alone, which say what collides', async () => {
    Object.assign(env, { heldAtMs: Date.now(), bindings: [{ projectSlug: 'shop', rootPath: '/work/shop' }] });
    const work = mount();
    expect(await screen.findByTestId('work-screen')).toBeInTheDocument();
    expect(env.root).toBe('/work/shop');
    expect(env.compared).toEqual([]);
    work.unmount();
    const computer = mount({ view: 'resources' });
    expect(await screen.findByTestId('work-screen')).toBeInTheDocument();
    expect(env.compared).toEqual([]);
    computer.unmount();
    mount({ view: 'worktrees' });
    expect(await screen.findByTestId('work-screen')).toBeInTheDocument();
    expect(env.compared).toContain('/work/shop');
  });

  it('reads the repository of a session pressed in the menu bar, whatever is connected here, and forgets the choice where they are one', async () => {
    Object.assign(env, { heldAtMs: Date.now(), bindings: [{ projectSlug: 'shop', rootPath: '/work/shop' }] });
    mount();
    await waitFor(() => expect(env.root).toBe('/work/shop'));
    act(() => arrivingSession.write({ process: 7, startedAtMs: 1, repository: '/work/tools', isOfOpenFolder: false }));
    await waitFor(() => expect(env.root).toBe('/work/tools'));
    act(() => arrivingSession.write({ process: 8, startedAtMs: 1, repository: '/work/shop', isOfOpenFolder: true }));
    await waitFor(() => expect(env.root).toBe('/work/shop'));
    act(() => arrivingSession.write(null));
  });

  it('reads the code of the folder opened next, not that of a session pressed while another was open', async () => {
    env.heldAtMs = Date.now();
    const page = mount();
    act(() => arrivingSession.write({ process: 7, startedAtMs: 1, repository: '/work/tools', isOfOpenFolder: false }));
    await waitFor(() => expect(env.root).toBe('/work/tools'));
    act(() => arrivingSession.write(null));
    page.unmount();
    env.vaultRoot = '/work/blog';
    const next = mount();
    await waitFor(() => expect(env.root).toBe('/work/blog'));
    next.unmount();
    env.vaultRoot = '/work/shop/atlas';
    mount();
    await waitFor(() => expect(env.root).toBe('/work/tools'));
  });

  it('leaves the open folder to be read by itself for a session of its own project, where no code is connected', async () => {
    Object.assign(env, { heldAtMs: Date.now(), vaultRoot: '/work/shop/own' });
    mount();
    act(() => arrivingSession.write({ process: 7, startedAtMs: 1, repository: '/work/shop', isOfOpenFolder: true }));
    await waitFor(() => expect(env.root).toBe('/work/shop/own'));
    act(() => arrivingSession.write(null));
  });

  it('keeps load on for the repository chosen next, and tells it off once when Monitor is left', async () => {
    env.heldAtMs = Date.now();
    const page = mount({ view: 'resources' });
    await waitFor(() => expect(env.loadTold).toContain(true));
    fireEvent.click(await screen.findByTestId('work-status-choose'));
    await waitFor(() => expect(env.root).toBe('/work/other'));
    await act(async () => {});
    expect(env.loadTold).not.toContain(false);
    page.unmount();
    await act(async () => {});
    expect(env.loadTold.filter((on) => !on)).toHaveLength(1);
  });

  it('offers a folder and reads none in place of a connected one that is gone', async () => {
    env.gone = [{ projectSlug: 'shop', rootPath: '/work/todo-shop' }];
    mount();
    expect(await screen.findByTestId('stage')).toBeInTheDocument();
    expect(env.stage).toMatchObject({ goneProject: 'shop' });
    expect(env.stage?.ungrantedRoot).toBeUndefined();
    expect(env.root).toBeNull();
  });

  it('reads the folder connected on another screen without a restart', async () => {
    env.gone = [{ projectSlug: 'shop', rootPath: '/work/todo-shop' }];
    mount();
    await screen.findByTestId('stage');
    Object.assign(env, { bindings: [{ projectSlug: 'shop', rootPath: '/work/shop' }], gone: [] });
    act(() => { lookAtGitAgain(); });
    await waitFor(() => expect(env.root).toBe('/work/shop'));
  });

  it.each([['ungranted', false], ['ungranted-newer', true]] as const)('asks for the folder when its read is %s', async (status, newerGrants) => {
    Object.assign(env, { status, bindings: [{ projectSlug: 'shop', rootPath: '/work/shop' }] });
    mount();
    expect(await screen.findByTestId('stage')).toBeInTheDocument();
    expect(env.stage).toMatchObject({ ungrantedRoot: '/work/shop', newerGrants });
  });

  it('stands where the last work was started while no folder is open, and asks for one only where there was none', async () => {
    Object.assign(env, { vaultRoot: null, worked: null });
    const { unmount } = mount();
    await act(async () => undefined);
    expect([env.root, screen.queryByTestId('stage')], 'nothing is offered before that is known').toEqual([null, null]);
    unmount();
    env.worked = ['/work/blog', '/work/shop'];
    mount();
    await waitFor(() => expect(env.root).toBe('/work/shop'));
  });

  it('offers a folder where none is open and no work was ever started', async () => {
    env.vaultRoot = null;
    mount();
    await screen.findByTestId('stage');
    expect(env.root).toBeNull();
  });

  it('leaves an open folder where it is, whatever was worked on last', async () => {
    env.worked = ['/work/blog'];
    mount();
    await waitFor(() => expect(env.root).toBe('/work/shop/atlas'));
  });

  it("still reads the open folder's own repository where nothing was ever connected", async () => {
    mount();
    await waitFor(() => expect(env.root).toBe('/work/shop/atlas'));
  });
});
