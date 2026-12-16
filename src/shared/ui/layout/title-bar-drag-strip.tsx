import { useSyncExternalStore } from 'react';

import { cn } from '@/shared/lib/cn';
import { isDesktopShell } from '@/shared/lib/desktop-shell/desktop-shell';

const subscribeToRuntime = () => () => {};
const notDesktopBeforeHydration = () => false;

/**
 * The window's grip where no page title bar draws one: a transparent band of the title bar's height
 * that moves the installed app's window and zooms it on a double click. Only the app draws it.
 *
 * - `window` (a screen with no bar and no rail: first run, a folder still opening, a terminal
 *   state) lies over the whole window; such a screen keeps its controls out of the band, which
 *   also holds the macOS window buttons.
 * - `map` (a full-bleed map, whose ground runs under the band) lies over its positioned parent and
 *   takes no z-index: placed right after the map's ground, it covers the ground alone, and the
 *   chrome drawn after it or above it (toolbar, panels, the agent button) stays pressable.
 */
export function TitleBarDragStrip({ place = 'window' }: { place?: 'window' | 'map' }) {
  const desktop = useSyncExternalStore(subscribeToRuntime, isDesktopShell, notDesktopBeforeHydration);
  if (!desktop) return null;
  return (
    <div
      aria-hidden
      data-tauri-drag-region=""
      data-testid="title-bar-drag-strip"
      data-place={place}
      className={cn(
        'inset-x-0 top-0 h-[var(--app-title-bar-height)]',
        place === 'map' ? 'absolute' : 'fixed z-10',
      )}
    />
  );
}
