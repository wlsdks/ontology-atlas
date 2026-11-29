import { act, render } from '@testing-library/react';
import {
  createBrowserHistory,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { useSyncExternalStore, type ReactNode } from 'react';

import { parseSearch, stringifySearch } from '@/shared/lib/navigation/atlas-search';

/**
 * Renders `ui` as the screen at `address` under a router set up as the app's is: text queries,
 * trailing slashes and a `$locale` segment, so a typed `Link` writes the `href` the app would and a
 * press moves the router. Every path below the language reaches the same screen.
 */
export async function renderInAppRouter(ui: ReactNode, { address = '/en/' }: { address?: string } = {}) {
  const root = createRootRoute();
  const screen = createRoute({ getParentRoute: () => root, path: '$locale/$', component: () => <>{ui}</> });
  const history = createMemoryHistory({ initialEntries: [address] });
  const router = createRouter({
    routeTree: root.addChildren([screen]),
    history,
    parseSearch,
    stringifySearch,
    trailingSlash: 'always',
  });
  let rendered: ReturnType<typeof render> | undefined;
  await act(async () => {
    rendered = render(<RouterProvider router={router} />);
  });
  return { ...rendered!, router, history };
}

/**
 * Renders a screen that reads its query from its route, at the address the window shows, under a router
 * set up as the app's is and writing the window's history. `screen` receives the query as the route's
 * `validateSearch` types it, so a write moves the router and the screen renders the new query.
 * `rerender` draws the screen again for state the test changed outside the router.
 */
export async function renderScreenInRouter<Search extends object>(
  screen: (search: Search) => ReactNode,
  { validateSearch }: { validateSearch: (raw: Record<string, unknown>) => Search },
) {
  let drawn = 0;
  const redraws = new Set<() => void>();
  const subscribe = (redraw: () => void) => {
    redraws.add(redraw);
    return () => redraws.delete(redraw);
  };
  const root = createRootRoute();
  const screenRoute = createRoute({
    getParentRoute: () => root,
    path: '$locale/$',
    validateSearch,
    component: function Screen() {
      useSyncExternalStore(subscribe, () => drawn);
      return <>{screen(screenRoute.useSearch() as Search)}</>;
    },
  });
  const history = createBrowserHistory();
  const router = createRouter({
    routeTree: root.addChildren([screenRoute]),
    history,
    parseSearch,
    stringifySearch,
    trailingSlash: 'always',
  });
  let rendered: ReturnType<typeof render> | undefined;
  await act(async () => {
    rendered = render(<RouterProvider router={router} />);
  });
  const rerender = () =>
    act(() => {
      drawn += 1;
      for (const redraw of redraws) redraw();
    });
  return { ...rendered!, rerender, router, history };
}

/** Where the router stands now, as the address bar would show it. */
export function addressOf(router: { state: { location: { href: string } } }): string {
  return router.state.location.href;
}
