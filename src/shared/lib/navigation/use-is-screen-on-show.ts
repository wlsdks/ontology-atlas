import { useMatch, useRouter } from '@tanstack/react-router';
import { useCallback } from 'react';

import { readMapNavigationPending } from './map-navigation-pending';
import { keepsRoute, stripLocalePrefix } from './nav-destination';
import { readCrossfadeTarget } from './route-crossfade';

const withoutTrailingSlash = (pathname: string) => pathname.replace(/\/+$/, '');

/**
 * Whether the screen that holds the returned reader is still the one a person is on, asked when
 * something ends rather than at render. Mounted is not enough: a Map press holds the screen under
 * its cover for a crossfade before it navigates (`beginMapNavigation`), any other press fades the
 * screen out first (`navigateWithCrossfade`), and the router names the next screen before that
 * screen renders, so the one being left stays mounted for a while. A result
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
    return leaving === null || withoutTrailingSlash(leaving.from.split(/[?#]/, 1)[0]!) !== withoutTrailingSlash(stripLocalePrefix(screenPath));
  }, [router, screenPath]);
}
