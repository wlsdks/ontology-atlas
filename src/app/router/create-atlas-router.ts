import { createRouter, type RouterHistory } from '@tanstack/react-router';

import { replayBuildFacts, type BuildFacts } from '../routes/-site/build-facts';
import { routeTree } from '../route-tree.gen';
import { parseSearch, stringifySearch } from '@/shared/lib/navigation/atlas-search';

/**
 * The one router of the app. Addresses keep the shape `/<language>/<screen>/?query#hash`: a trailing
 * slash always, a query that is text only, and the router the only writer of history: a screen changes its
 * query through `router.navigate`, never through `window.history`.
 */
export function createAtlasRouter({ history, buildFacts }: { history?: RouterHistory; buildFacts?: BuildFacts } = {}) {
  return createRouter({
    routeTree,
    ...(history ? { history } : {}),
    context: { buildFacts: buildFacts ?? replayBuildFacts({}) },
    parseSearch,
    stringifySearch,
    trailingSlash: 'always',
    scrollRestoration: true,
    defaultPreload: false,
  });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAtlasRouter>;
  }
}
