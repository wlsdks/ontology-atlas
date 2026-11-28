import { act, render } from '@testing-library/react';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import type { ReactNode } from 'react';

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

/** Where the router stands now, as the address bar would show it. */
export function addressOf(router: { state: { location: { href: string } } }): string {
  return router.state.location.href;
}
