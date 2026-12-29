/**
 * A pressed "Add to Atlas" link among separate screens, as the app has them: the link's address is a
 * redirect to Agents, so each step the arrival takes could put another screen on show.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { emit } from '@tauri-apps/api/event';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, redirect, RouterProvider } from '@tanstack/react-router';
import { useEffect } from 'react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../messages/en.json';
import { mcpTarget } from '../routes/-redirects/retired-address-targets';
import { ConnectorsPanel, useVaultConnectors } from '@/features/mcp-connectors';
import { parseSearch, stringifySearch } from '@/shared/lib/navigation/atlas-search';

import { InstallLinkArrivals } from './InstallLinkArrivals';

const payloadOf = (name: string) => btoa(JSON.stringify({ name, command: '/opt/homebrew/bin/npx', args: ['-y', name] }));
const emptyFolder = {
  getDirectoryHandle: async () => {
    throw new DOMException('not found', 'NotFoundError');
  },
} as unknown as FileSystemDirectoryHandle;

let waiting: string | null;
const agentsLeft = vi.fn();
const rootShown = vi.fn();
const formsShown: string[] = [];

/** Tells the page without waiting for it, so a second press can come while the first is on its way. */
function tellPage(name: string) {
  waiting = `/mcp/?tab=connectors&install=${payloadOf(name)}`;
  return emit('install-link-waiting');
}

function Agents() {
  const store = useVaultConnectors(emptyFolder);
  useEffect(() => agentsLeft, []);
  return <ConnectorsPanel handle={emptyFolder} store={store} openFolderAction={null} />;
}

function Root() {
  useEffect(() => rootShown(), []);
  return <p>Root</p>;
}

async function openApp(address: string) {
  const root = createRootRoute();
  const language = createRoute({
    getParentRoute: () => root,
    path: '$locale',
    component: () => (
      <IntlProvider locale="en" messages={en}>
        <InstallLinkArrivals />
        <Outlet />
      </IntlProvider>
    ),
  });
  const under = { getParentRoute: () => language };
  const history = createMemoryHistory({ initialEntries: [address] });
  const router = createRouter({
    routeTree: root.addChildren([
      language.addChildren([
        createRoute({ ...under, path: '/', component: Root }),
        createRoute({ ...under, path: 'agents', component: Agents }),
        createRoute({ ...under, path: 'topology', component: () => <p>Map</p> }),
        createRoute({ ...under, path: 'work-status', component: () => <p>Work</p> }),
        createRoute({
          ...under,
          path: 'mcp',
          beforeLoad: ({ search }) => {
            throw redirect({ ...mcpTarget(search), params: { locale: 'en' }, replace: true } as never);
          },
        }),
      ]),
    ]),
    history,
    parseSearch,
    stringifySearch,
    trailingSlash: 'always',
  });
  await act(async () => void render(<RouterProvider router={router} />));
  return { router, history };
}

const formName = () => screen.getByTestId('connectors-custom-name');

beforeEach(() => {
  waiting = null;
  agentsLeft.mockClear();
  rootShown.mockClear();
  formsShown.length = 0;
  (globalThis as { isTauri?: boolean }).isTauri = true;
  mockIPC(
    (command) => {
      if (command !== 'take_install_link') return null;
      const address = waiting;
      waiting = null;
      return address;
    },
    { shouldMockEvents: true },
  );
});

afterEach(() => {
  // Detaches the listener while the mocked event bridge still stands.
  cleanup();
  clearMocks();
  delete (globalThis as { isTauri?: boolean }).isTauri;
});

it('goes to an address of the menu bar as a move of its own, so Back leads to the screen left', async () => {
  const { router, history } = await openApp('/en/topology/?p=concept');
  waiting = '/this-computer/?view=clean-up';
  await act(() => emit('install-link-waiting'));
  await waitFor(() => expect(router.state.location.pathname).toBe('/en/this-computer/'));
  expect(router.state.location.search).toEqual({ view: 'clean-up' });
  history.back();
  await waitFor(() => expect(router.state.location.pathname).toBe('/en/topology/'));
});

describe('an "Add to Atlas" link over separate screens', () => {
  it('pressed again after its form was closed reopens it without leaving Agents', async () => {
    const { router, history } = await openApp('/en/topology/?p=concept');
    await act(() => tellPage('notion'));
    await waitFor(() => expect(formName()).toHaveValue('notion'));
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('connectors-add-dialog')).toBeNull());

    await act(() => tellPage('notion'));

    await waitFor(() => expect(formName()).toHaveValue('notion'));
    expect(agentsLeft).not.toHaveBeenCalled();
    expect(rootShown).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe('/en/agents/');
    history.back();
    await waitFor(() => expect(router.state.location.pathname).toBe('/en/topology/'));
  });

  it('pressed twice in a row over its closed form opens it once and leaves one history entry', async () => {
    const { router, history } = await openApp('/en/topology/?p=concept');
    await act(() => tellPage('notion'));
    await waitFor(() => expect(formName()).toHaveValue('notion'));
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('connectors-add-dialog')).toBeNull());

    await act(async () => {
      await tellPage('notion');
      await tellPage('notion');
    });

    await waitFor(() => expect(formName()).toHaveValue('notion'));
    expect(agentsLeft).not.toHaveBeenCalled();
    expect(rootShown).not.toHaveBeenCalled();
    history.back();
    await waitFor(() => expect(router.state.location.pathname).toBe('/en/topology/'));
  });

  it('followed by another link while it is reopening opens only the other one', async () => {
    const { router } = await openApp('/en/topology/?p=concept');
    await act(() => tellPage('notion'));
    await waitFor(() => expect(formName()).toHaveValue('notion'));
    const unsubscribe = router.subscribe('onResolved', ({ toLocation }) => {
      const { install } = toLocation.search as { install?: string };
      if (install) formsShown.push(JSON.parse(atob(install)).name);
    });

    await act(async () => {
      await tellPage('notion');
      await tellPage('linear');
    });

    await waitFor(() => expect(formName()).toHaveValue('linear'));
    await waitFor(() => expect(router.state.status).toBe('idle'));
    unsubscribe();
    expect(formName()).toHaveValue('linear');
    expect(formsShown).toEqual(['linear']);
    expect(agentsLeft).not.toHaveBeenCalled();
  });
});
