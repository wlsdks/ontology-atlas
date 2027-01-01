/** A session pressed in the menu bar: its project first, then Work with the session to select. */
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { emit } from '@tauri-apps/api/event';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { StrictMode } from 'react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { holdRunning } from '@/shared/lib/navigation/running-things';
import { arrivingSession, pressedSession, pressedSessionOf } from '@/shared/lib/navigation/session-arrival';
import { answerAskedClose, askedClose, useUnsavedText } from '@/shared/lib/navigation/unsaved-text';
import { renderInAppRouter } from '@/tests/helpers/app-router';
import { waitFor } from '@/tests/helpers/wait-for';

import projects from '../../../messages/en/projects.json';
import { InstallLinkArrivals } from './InstallLinkArrivals';
import { PressedSessionArrival } from './PressedSessionArrival';

const vault = vi.hoisted(() => ({ handle: null as unknown, status: 'idle', restoreAttempted: true, openAt: vi.fn() }));
const redraw = vi.hoisted(() => ({ now: () => undefined as void }));
vi.mock('@/entities/vault-session', async () => {
  const { useReducer } = await import('react');
  return {
    useLocalVault: () => {
      const [, draw] = useReducer((drawn: number) => drawn + 1, 0);
      redraw.now = draw;
      return { ...vault };
    },
  };
});
vi.mock('@/views/all-projects', () => import('../../views/all-projects/ui/EndsChatQuestion'));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (importOriginal) => ({ ...(await importOriginal<object>()), getTauriVaultRootPath: (handle: { root: string }) => handle.root }));
vi.mock('@/shared/lib/open-vault/tauri-open-vault-tree-facts', () => ({ readPickedFolder: (path: string) => picked(path) }));

const inFront = (root: string) => Object.assign(vault, { handle: { root, name: 'shop' }, status: 'loaded' });
/** What Rust reads in the folder: one granted for its code alone is refused. */
let picked: (path: string) => Promise<{ map: string | null; mapElsewhere: string | null; isCode: boolean; projectRoot: null }>;
let waiting: string | null;
const press = async (text: string) => {
  waiting = text;
  await act(() => emit('install-link-waiting'));
};
const STARTED = 1_795_300_000_000;
/** What Rust hands over: the repository, the chosen folders of the project, and those of others in them. */
const session = (process: number, repository: string, folders: string[] = [repository], others: string[] = []) => [`session:${process}:${STARTED}`, repository, ...folders, '', ...others].join('\n');
const arrived = (process: number, repository: string, isOfOpenFolder = true) => expect.objectContaining({ process, startedAtMs: STARTED, repository, isOfOpenFolder });
const BLOG = session(42, '/dev/my: blog');

function Draft() {
  useUnsavedText(true);
  return null;
}
const page = (isFollowed: boolean, hasDraft: boolean) => (
  <StrictMode>
    <IntlProvider locale="en" timeZone="UTC" messages={{ projects }}>
      <InstallLinkArrivals />
      {isFollowed ? <PressedSessionArrival /> : null}
      {hasDraft ? <Draft /> : null}
    </IntlProvider>
  </StrictMode>
);
type Opened = Awaited<ReturnType<typeof renderInAppRouter>>['router'];
const open = async ({ address = '/ko/topology/?p=concept', isFollowed = true, hasDraft = false } = {}) => (await renderInAppRouter(page(isFollowed, hasDraft), { address })).router;

beforeEach(() => {
  waiting = null;
  picked = async () => ({ map: 'atlas', mapElsewhere: null, isCode: true, projectRoot: null });
  vault.openAt.mockReset().mockResolvedValue({ opened: true });
  vault.restoreAttempted = true;
  inFront('/dev/shop/atlas');
  (globalThis as { isTauri?: boolean }).isTauri = true;
  mockIPC((command) => {
    if (command !== 'take_install_link') return null;
    const text = waiting;
    waiting = null;
    return text;
  }, { shouldMockEvents: true });
});
afterEach(() => {
  cleanup();
  clearMocks();
  holdRunning('chats', 0);
  pressedSession.write(null);
  arrivingSession.write(null);
  delete (globalThis as { isTauri?: boolean }).isTauri;
});

it('goes to Work at once for the project in front, and asks nothing', async () => {
  holdRunning('chats', 1);
  const router = await open();
  await press(session(7, '/dev/shop'));
  await waitFor(() => expect(arrivingSession.read()).toEqual(arrived(7, '/dev/shop')));
  expect(router.state.location.href, 'neither the folder nor the process').toBe('/ko/work-status/');
  expect(vault.openAt).not.toHaveBeenCalled();
});

it('brings a task started here by its id, and takes no other word for one', async () => {
  await open();
  await press(['task:0b5b52b6-7f00-4c12-9d1e-3a5b8f7c9e10', '/dev/shop', '/dev/shop', ''].join('\n'));
  await waitFor(() => expect(arrivingSession.read()).toEqual(expect.objectContaining({ task: '0b5b52b6-7f00-4c12-9d1e-3a5b8f7c9e10', repository: '/dev/shop', isOfOpenFolder: true })));
  expect(pressedSessionOf('task:<x>\n/dev/shop\n/dev/shop\n')).toBeNull();
});

it.each([
  ['another map of the same repository', '/dev/shop/atlas', ['/dev/shop/wiki', '/dev/shop/atlas']],
  ['a map in a worktree of it', '/dev/shop-fix/atlas', ['/dev/shop', '/dev/shop-fix']],
  ['a map in a worktree of it that lies in another project', '/dev/shop/parts/fix/atlas', ['/dev/shop', '/dev/shop/parts/fix']],
])('stays where %s is open', async (_which, root, folders) => {
  inFront(root);
  const router = await open();
  await press(session(7, '/dev/shop', folders, ['/dev/shop/parts']));
  await waitFor(() => expect(arrivingSession.read()).toEqual(arrived(7, '/dev/shop')));
  expect(router.state.location.pathname).toBe('/ko/work-status/');
  expect(vault.openAt).not.toHaveBeenCalled();
});

it.each([
  ['another screen', (router: Opened) => router.navigate({ to: '/$locale/git/', params: { locale: 'ko' } })],
  ['one outside the folder', () => void cleanup()],
])('looks no longer for a session once Work is left for %s', async (_which, leave) => {
  const router = await open();
  await press(session(7, '/dev/shop'));
  await waitFor(() => expect(arrivingSession.read()).not.toBeNull());
  await act(() => leave(router));
  expect(arrivingSession.read()).toBeNull();
});

it('opens the project of the session where a map of another one inside it is open', async () => {
  inFront('/dev/shop/parts/atlas');
  await open();
  await press(session(7, '/dev/shop', ['/dev/shop'], ['/dev/shop/parts']));
  await waitFor(() => expect(arrivingSession.read()).toEqual(arrived(7, '/dev/shop')));
  expect(vault.openAt).toHaveBeenCalledExactlyOnceWith('/dev/shop', { isOfChoice: true });
});

it('looks no longer for a session once anything else is pressed', async () => {
  await open();
  await press(session(7, '/dev/shop'));
  await waitFor(() => expect(arrivingSession.read()).not.toBeNull());
  await press('setting:workshop-read-sessions');
  expect(arrivingSession.read()).toBeNull();
});

it('opens the project of the session first where another is open', async () => {
  let land: (result: { opened: boolean }) => void = () => undefined;
  vault.openAt.mockReturnValue(new Promise((resolve) => (land = resolve)));
  const router = await open();
  await press(BLOG);
  await waitFor(() => expect(vault.openAt).toHaveBeenCalledExactlyOnceWith('/dev/my: blog', { isOfChoice: true }));
  expect(router.state.location.pathname).toBe('/ko/topology/');
  await act(async () => land({ opened: true }));
  await waitFor(() => expect(arrivingSession.read()).toEqual(arrived(42, '/dev/my: blog')));
  expect(router.state.location.pathname).toBe('/ko/work-status/');
});

it('changes nothing where the project did not open', async () => {
  vault.openAt.mockResolvedValue({ opened: false });
  const router = await open();
  await press(BLOG);
  await waitFor(() => expect(pressedSession.read()).toBeNull());
  expect(router.state.location.href).toBe('/ko/topology/?p=concept');
  expect(arrivingSession.read()).toBeNull();
});

it('asks before a conversation ends, and changes nothing where the person stays', async () => {
  holdRunning('chats', 1);
  const router = await open();
  await press(BLOG);
  const question = await screen.findByTestId('all-projects-ends-chat');
  expect(question).toHaveTextContent('Open my: blog?');
  expect(question).toHaveTextContent('AI is working in shop.');
  fireEvent.click(within(question).getByRole('button', { name: projects.all.stay }));
  await act(async () => {});
  expect(vault.openAt).not.toHaveBeenCalled();
  expect(router.state.location.href).toBe('/ko/topology/?p=concept');
  expect([pressedSession.read(), arrivingSession.read()]).toEqual([null, null]);

  await press(BLOG);
  fireEvent.click(within(await screen.findByTestId('all-projects-ends-chat')).getByRole('button', { name: projects.all.open }));
  await waitFor(() => expect(arrivingSession.read()).toEqual(arrived(42, '/dev/my: blog')));
  expect(vault.openAt).toHaveBeenCalledOnce();
});

it('leaves the open project for a folder chosen for its code alone, and has Work read that one', async () => {
  picked = async () => { throw new Error('vault-root-not-granted'); };
  holdRunning('chats', 1);
  const router = await open();
  await press(session(42, '/dev/tools'));
  await waitFor(() => expect(arrivingSession.read()).toEqual(arrived(42, '/dev/tools', false)));
  expect(router.state.location.pathname).toBe('/ko/work-status/');
  expect(vault.openAt).not.toHaveBeenCalled();
  expect(screen.queryByTestId('all-projects-ends-chat')).toBeNull();
});

it('opens the project of code without a map, as it is', async () => {
  picked = async () => ({ map: null, mapElsewhere: null, isCode: true, projectRoot: null });
  await open();
  await press(session(42, '/dev/tools'));
  await waitFor(() => expect(arrivingSession.read()).toEqual(arrived(42, '/dev/tools')));
  expect(vault.openAt).toHaveBeenCalledOnce();
});

it('opens no project whose map stands under another name, which asks first', async () => {
  picked = async () => ({ map: null, mapElsewhere: 'docs-map', isCode: true, projectRoot: null });
  await open();
  await press(session(42, '/dev/tools'));
  await waitFor(() => expect(arrivingSession.read()).toEqual(arrived(42, '/dev/tools', false)));
  expect(vault.openAt).not.toHaveBeenCalled();
});

it('waits at launch for the folder of the last run, which may be the one', async () => {
  Object.assign(vault, { handle: null, status: 'idle', restoreAttempted: false });
  waiting = session(7, '/dev/shop');
  const router = await open();
  await waitFor(() => expect(pressedSession.read()).not.toBeNull());
  await act(async () => {});
  expect(router.state.location.pathname).toBe('/ko/topology/');
  expect(vault.openAt).not.toHaveBeenCalled();
  inFront('/dev/shop/atlas');
  vault.restoreAttempted = true;
  act(() => redraw.now());
  await waitFor(() => expect(arrivingSession.read()).toEqual(arrived(7, '/dev/shop')));
  expect(vault.openAt).not.toHaveBeenCalled();
});

it('lets a later press take the place of a session still on its way', async () => {
  let land: (result: { opened: boolean }) => void = () => undefined;
  vault.openAt.mockReturnValue(new Promise((resolve) => (land = resolve)));
  const router = await open();
  await press(BLOG);
  await waitFor(() => expect(vault.openAt).toHaveBeenCalled());
  await press('/mcp/?tab=connectors&install=e31');
  await act(async () => land({ opened: true }));
  expect(router.state.location.pathname).toBe('/ko/mcp/');
  expect(arrivingSession.read()).toBeNull();
});

it('asks about unsaved words before it leaves their screen, and stays where they are kept', async () => {
  const router = await open({ hasDraft: true });
  await press(session(7, '/dev/shop'));
  await waitFor(() => expect(askedClose()).not.toBeNull());
  act(() => answerAskedClose(false));
  await waitFor(() => expect(pressedSession.read()).toBeNull());
  expect(router.state.location.pathname).toBe('/ko/topology/');
  expect(arrivingSession.read()).toBeNull();
});

it('leaves the guide for Work, where the session is followed', async () => {
  const router = await open({ address: '/ko/guide/', isFollowed: false });
  await press(BLOG);
  await waitFor(() => expect(router.state.location.pathname).toBe('/ko/work-status/'));
  expect(pressedSession.read()).toEqual({ process: 42, startedAtMs: STARTED, repository: '/dev/my: blog', folders: ['/dev/my: blog'], others: [] });
});

it('leaves one step to go back however often the session is pressed', async () => {
  const { router, history } = await renderInAppRouter(page(true, false), { address: '/ko/topology/?p=concept' });
  for (const process of [7, 8]) {
    await press(session(process, '/dev/shop'));
    await waitFor(() => expect(arrivingSession.read()).toEqual(arrived(process, '/dev/shop')));
    // As Work selects it.
    await act(() => router.navigate({ to: '/$locale/work-status/', params: { locale: 'ko' }, search: { session: `k${process}` }, replace: true }));
  }
  act(() => history.back());
  await waitFor(() => expect(router.state.location.href).toBe('/ko/topology/?p=concept'));
});
