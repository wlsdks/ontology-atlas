import { useMatch, useRouter } from '@tanstack/react-router';
import { useCallback } from 'react';

import { isBeforeMapPress, readMapNavigationPending } from './map-navigation-pending';
import { keepsRoute, stripLocalePrefix } from './nav-destination';
import { readCrossfadeTarget } from './route-crossfade';

const withoutTrailingSlash = (pathname: string) => pathname.replace(/\/+$/, '');

/**
 * Whether the screen that holds the returned reader is still the one a person is on, asked when
 * something ends rather than at render. Mounted is not enough: the screen being left stands whole
 * until the next one can be drawn (`navigateWithCrossfade`, `beginMapNavigation`), and the router
 * names the next screen before that screen renders. A result
 * that lands meanwhile is for wherever the person is going, not for this screen.
 */
export function useIsScreenOnShow(): () => boolean {
  const router = useRouter();
  const screenPath = useMatch({ strict: false, select: (match) => withoutTrailingSlash(match.pathname) });
  return useCallback(() => {
    if (withoutTrailingSlash(router.latestLocation.pathname) !== screenPath) return false;
    const next = readCrossfadeTarget();
    if (next !== null && !keepsRoute(next, screenPath)) return false;
    const leaving = readMapNavigationPending();
    return leaving === null || !isBeforeMapPress(leaving, stripLocalePrefix(screenPath));
  }, [router, screenPath]);
}
