import { useEffect } from 'react';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider, useNavigate } from '@tanstack/react-router';
import { afterEach, expect, it } from 'vitest';

import { RouteAnnouncer } from './RouteAnnouncer';

afterEach(cleanup);

it('reads the new screen out though the screen rewrites its query before its title stands', async () => {
  const root = createRootRoute({ component: () => <><RouteAnnouncer /><Outlet /></> });
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({ getParentRoute: () => root, path: 'wiki' }),
      createRoute({ getParentRoute: () => root, path: 'map' }),
    ]),
    history: createMemoryHistory({ initialEntries: ['/wiki'] }),
  });
  document.title = 'Wiki';
  await act(async () => void render(<RouterProvider router={router as never} />));
  await act(() => router.navigate({ to: '/map' as never }));
  await act(() => router.navigate({ to: '/map' as never, search: { view: 'neural' } as never, replace: true }));
  // The app's bare name stands while the screen's code loads.
  await act(async () => void (document.title = 'Ontology Atlas'));
  act(() => void (document.title = 'Map'));
  await waitFor(() => expect(screen.getByTestId('route-announcer').textContent).toBe('Map'));
});

it('reads the new screen out though its title stands and its query changes before the router resolves', async () => {
  function Git() {
    const navigate = useNavigate();
    useEffect(() => {
      document.title = 'Git';
      void navigate({ to: '/git' as never, search: { tab: 'changes' } as never, replace: true });
    }, [navigate]);
    return null;
  }
  const root = createRootRoute({ component: () => <><RouteAnnouncer /><Outlet /></> });
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({ getParentRoute: () => root, path: 'wiki' }),
      createRoute({ getParentRoute: () => root, path: 'git', component: Git }),
    ]),
    history: createMemoryHistory({ initialEntries: ['/wiki'] }),
  });
  document.title = 'Wiki';
  await act(async () => void render(<RouterProvider router={router as never} />));
  await act(() => router.navigate({ to: '/git' as never }));
  await waitFor(() => expect(screen.getByTestId('route-announcer').textContent).toBe('Git'));
});
