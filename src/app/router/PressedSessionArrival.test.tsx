/** A session pressed in the menu bar: its project first, then Work with the session to select. */
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { emit } from '@tauri-apps/api/event';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { holdRunning } from '@/shared/lib/navigation/running-things';
import { arrivingSession, pressedSession } from '@/shared/lib/navigation/session-arrival';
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
let picked: (path: string) => Promise<{ map: string | null; isCode: boolean; projectRoot: null }>;
let waiting: string | null;
const press = async (text: string) => {
  waiting = text;
  await act(() => emit('install-link-waiting'));
};
const BLOG = 'session:42:/dev/my: blog';

function Draft() {
  useUnsavedText(true);
  return null;
}
const page = (isFollowed: boolean, hasDraft: boolean) => (
  <IntlProvider locale="en" timeZone="UTC" messages={{ projects }}>
    <InstallLinkArrivals />
    {isFollowed ? <PressedSessionArrival /> : null}
    {hasDraft ? <Draft /> : null}
  </IntlProvider>
);
const open = async ({ address = '/ko/topology/?p=concept', isFollowed = true, hasDraft = false } = {}) => (await renderInAppRouter(page(isFollowed, hasDraft), { address })).router;

beforeEach(() => {
  waiting = null;
  picked = async () => ({ map: 'atlas', isCode: true, projectRoot: null });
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
  await press('session:7:/dev/shop');
  await waitFor(() => expect(arrivingSession.read()).toEqual({ process: 7, repository: null }));
  expect(router.state.location.href, 'neither the folder nor the process').toBe('/ko/work-status/');
  expect(vault.openAt).not.toHaveBeenCalled();
});

it('opens the project of the session first where another is open', async () => {
  let land: (result: { opened: boolean }) => void = () => undefined;
  vault.openAt.mockReturnValue(new Promise((resolve) => (land = resolve)));
  const router = await open();
  await press(BLOG);
  await waitFor(() => expect(vault.openAt).toHaveBeenCalledExactlyOnceWith('/dev/my: blog', { isOfChoice: true }));
  expect(router.state.location.pathname).toBe('/ko/topology/');
  await act(async () => land({ opened: true }));
  await waitFor(() => expect(arrivingSession.read()).toEqual({ process: 42, repository: null }));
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
  await waitFor(() => expect(arrivingSession.read()).toEqual({ process: 42, repository: null }));
  expect(vault.openAt).toHaveBeenCalledOnce();
});

it.each([
  ['chosen for its code alone', async () => { throw new Error('vault-root-not-granted'); }],
  ['of code without a map', async () => ({ map: null, isCode: true, projectRoot: null })],
])('leaves the open project for a folder %s, and has Work read that one', async (_which, reads) => {
  picked = reads;
  holdRunning('chats', 1);
  const router = await open();
  await press('session:42:/dev/tools');
  await waitFor(() => expect(arrivingSession.read()).toEqual({ process: 42, repository: '/dev/tools' }));
  expect(router.state.location.pathname).toBe('/ko/work-status/');
  expect(vault.openAt).not.toHaveBeenCalled();
  expect(screen.queryByTestId('all-projects-ends-chat')).toBeNull();
});

it('waits at launch for the folder of the last run, which may be the one', async () => {
  Object.assign(vault, { handle: null, status: 'idle', restoreAttempted: false });
  waiting = 'session:7:/dev/shop';
  const router = await open();
  await waitFor(() => expect(pressedSession.read()).not.toBeNull());
  await act(async () => {});
  expect(router.state.location.pathname).toBe('/ko/topology/');
  expect(vault.openAt).not.toHaveBeenCalled();
  inFront('/dev/shop/atlas');
  vault.restoreAttempted = true;
  act(() => redraw.now());
  await waitFor(() => expect(arrivingSession.read()).toEqual({ process: 7, repository: null }));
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
  await press('session:7:/dev/shop');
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
  expect(pressedSession.read()).toEqual({ folder: '/dev/my: blog', process: 42 });
});

it('leaves one step to go back however often the session is pressed', async () => {
  const { router, history } = await renderInAppRouter(page(true, false), { address: '/ko/topology/?p=concept' });
  for (const process of [7, 8]) {
    await press(`session:${process}:/dev/shop`);
    await waitFor(() => expect(arrivingSession.read()).toEqual({ process, repository: null }));
    // As Work selects it.
    await act(() => router.navigate({ to: '/$locale/work-status/', params: { locale: 'ko' }, search: { session: `k${process}` }, replace: true }));
  }
  history.back();
  await waitFor(() => expect(router.state.location.href).toBe('/ko/topology/?p=concept'));
});
