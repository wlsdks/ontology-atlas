import { useRouter } from '@tanstack/react-router';
import { useEffect, useEffectEvent } from 'react';

import { useLocalVault } from '@/entities/vault-session';
import { beginMapNavigation, cancelMapNavigation } from '@/shared/lib/navigation/map-navigation-pending';
import { isMapCanvasRoute, keepsRoute, stripLocalePrefix } from '@/shared/lib/navigation/nav-destination';
import { navigateWithCrossfade } from '@/shared/lib/navigation/route-crossfade';
import { useCommittedAddress } from '@/shared/lib/navigation/use-committed-address';

/** The router makes the move itself. */
const alreadyUnderWay = () => undefined;

/**
 * The moves no press of ours starts change the screen as a menu press does: Back and Forward, a key or the
 * trackpad, and every other way onto the map. The screen on show stands until the next can be drawn, and until
 * the map has drawn. A move to another page by a press fades where it is pressed (`Link`, the menu).
 */
export function useHistoryCrossfade(): void {
  const { history } = useRouter();
  const { pathname, searchString } = useCommittedAddress();
  const vault = useLocalVault('example', 'manifest');
  const onMove = useEffectEvent((next: string, isStep: boolean) => {
    const path = stripLocalePrefix(next);
    // The root shows the start screen where no folder is open, and Back to it closes the example.
    const showsMap = isMapCanvasRoute(path) && vault.manifest !== null && !(vault.example && path === '/');
    if (showsMap && !keepsRoute(next, pathname)) {
      beginMapNavigation(alreadyUnderWay, `${stripLocalePrefix(pathname)}${searchString}`);
      return;
    }
    if (!isStep) return;
    if (!showsMap) cancelMapNavigation();
    navigateWithCrossfade(path, alreadyUnderWay);
  });
  useEffect(
    () => history.subscribe(({ location, action }) => {
      if (action.type !== 'REPLACE') onMove(location.pathname, action.type !== 'PUSH');
    }),
    [history],
  );
}
