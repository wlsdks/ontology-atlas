import { useNavigate, useRouter } from '@tanstack/react-router';
import { useEffect, useEffectEvent } from 'react';

import { followInstallLinks } from '@/shared/lib/desktop-shell/tauri-install-link';
import { requestSurfacesClose } from '@/shared/lib/keyboard/surface-requests';
import { addressOfText, addressSearch } from '@/shared/lib/navigation/app-address';
import { cancelMapNavigation } from '@/shared/lib/navigation/map-navigation-pending';

/**
 * Goes to the connector form a pressed "Add to Atlas" link names, by the router, so the page is not
 * loaded again: the folder stays open, and what outlives a change of screen outlives this one. It
 * stands above every screen of a language, the guide's included. Any open dialog closes first: the
 * form is a dialog too.
 */
export function InstallLinkArrivals() {
  const navigate = useNavigate({ from: '/$locale' });
  const router = useRouter();

  const openLink = useEffectEvent(async (text: string) => {
    const address = addressOfText(text);
    cancelMapNavigation();
    requestSurfacesClose();
    const pressedAgain = router.latestLocation.search.install === addressSearch(address).install;
    if (pressedAgain) {
      // Going to the address already shown changes nothing, so a closed form would stay closed.
      await navigate({
        to: './',
        params: (current) => current,
        search: ({ install: _shown, ...rest }: Record<string, unknown>) => rest,
        replace: true,
        resetScroll: false,
      });
    }
    await navigate({ ...address, replace: pressedAgain });
  });

  useEffect(() => followInstallLinks((text) => void openLink(text)), []);
  return null;
}
