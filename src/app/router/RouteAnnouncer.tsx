import { useRouter } from '@tanstack/react-router';
import { useEffect, useState } from 'react';

import { SITE_NAME } from '@/shared/config/site/site-entity';

/**
 * A polite live region that reads the new screen's title out after each navigation. The screen writes
 * its title in its own commit, before or after the router resolves, so the region takes the title
 * once it differs from the one the previous screen left, whichever comes first. The app's bare name,
 * which stands while a screen's code still loads, names no screen.
 */
export function RouteAnnouncer() {
  const router = useRouter();
  const [announcement, setAnnouncement] = useState('');
  useEffect(() => {
    let leaving: string | null = null;
    let pending = false;
    let heading: string | null = null;
    const take = () => {
      if (!pending || document.title === leaving || document.title === SITE_NAME) return;
      pending = false;
      setAnnouncement(document.title);
    };
    const observer = new MutationObserver(take);
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    const stopBefore = router.subscribe('onBeforeNavigate', ({ toLocation }) => {
      // The new screen may rewrite its own query, before its title stands or before the router resolves:
      // still the same arrival.
      if (toLocation.pathname === heading) return;
      heading = toLocation.pathname;
      leaving = document.title;
      pending = false;
    });
    const stopResolved = router.subscribe('onResolved', ({ pathChanged }) => {
      if (!pathChanged) return;
      pending = true;
      take();
    });
    return () => {
      observer.disconnect();
      stopBefore();
      stopResolved();
    };
  }, [router]);
  return (
    <div role="status" aria-live="polite" aria-atomic="true" data-testid="route-announcer" className="sr-only">
      {announcement}
    </div>
  );
}
