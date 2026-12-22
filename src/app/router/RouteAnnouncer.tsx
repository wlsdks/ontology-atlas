import { useRouter } from '@tanstack/react-router';
import { useEffect, useState } from 'react';

/**
 * A polite live region that reads the new screen's title out after each navigation. The screen writes
 * its title in its own commit, before or after the router resolves, so the region takes the title
 * once it differs from the one the previous screen left, whichever comes first.
 */
export function RouteAnnouncer() {
  const router = useRouter();
  const [announcement, setAnnouncement] = useState('');
  useEffect(() => {
    let leaving: string | null = null;
    let pending = false;
    const take = () => {
      if (!pending || document.title === leaving) return;
      pending = false;
      setAnnouncement(document.title);
    };
    const observer = new MutationObserver(take);
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    const stopBefore = router.subscribe('onBeforeNavigate', ({ pathChanged }) => {
      // The new screen may rewrite its own query before its title stands; that is still the same arrival.
      if (!pathChanged && pending) return;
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
