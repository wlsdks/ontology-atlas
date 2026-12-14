import { useSyncExternalStore, type ComponentType } from 'react';
import type { StaticVaultSource } from '@/entities/docs-vault';
import type { HomeSearch } from '@/shared/lib/navigation/screen-searches';

/**
 * What `/` needs beyond the gateway once a visitor turns out to have a folder, or is in the
 * installed app: the map and the first-run screen. A first-time web visitor never fetches either,
 * so `/` costs about what `/download` does. The message catalog they read is the app route's.
 */
export interface RootWorkbenchViews {
  HomePage: ComponentType<{ search: HomeSearch }>;
  /** With `onOpenExample`, the door's Open group offers the bundled example. */
  FirstRunPage: ComponentType<{ onOpenExample?: (example: StaticVaultSource) => void }>;
}

let views: RootWorkbenchViews | null = null;
let pending: Promise<RootWorkbenchViews> | null = null;
const listeners = new Set<() => void>();

function loadViews(): Promise<RootWorkbenchViews> {
  if (!pending) {
    pending = Promise.all([import('@/views/home'), import('@/views/first-run')]).then(
      ([home, firstRun]) => {
        views = { HomePage: home.HomePage, FirstRunPage: firstRun.FirstRunPage };
        listeners.forEach((listener) => listener());
        return views;
      },
    );
    pending.catch(() => {
      pending = null;
    });
  }
  return pending;
}

export function requestRootWorkbench(): void {
  void loadViews().catch(() => undefined);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useRootWorkbenchViews(): RootWorkbenchViews | null {
  return useSyncExternalStore(
    subscribe,
    () => views,
    () => null,
  );
}
