import { useEffect, useSyncExternalStore } from 'react';

import { isAllProjectsRoute, resolveActiveNavDestination } from '@/shared/lib/navigation/nav-destination';

/** Whether the person came to Work from the screen of all projects, so that no project is meant yet. */
let isOverAll = false;
const listeners = new Set<() => void>();

function tell(next: boolean) {
  if (next === isOverAll) return;
  isOverAll = next;
  for (const listener of [...listeners]) listener();
}

/** Mounted with the shell. Any screen but Work shows either one project or all of them. */
export function useFollowScreens(pathname: string): void {
  useEffect(() => {
    if (isAllProjectsRoute(pathname)) tell(true);
    else if (resolveActiveNavDestination(pathname) !== 'workStatus') tell(false);
  }, [pathname]);
}

export const useIsOverAllProjects = (): boolean =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => isOverAll,
    () => false,
  );
