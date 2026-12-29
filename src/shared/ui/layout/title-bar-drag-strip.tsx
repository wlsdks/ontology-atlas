import { useSyncExternalStore } from 'react';

import { isDesktopShell } from '@/shared/lib/desktop-shell/desktop-shell';

const subscribeToRuntime = () => () => {};
const notDesktopBeforeHydration = () => false;

/**
 * The window's grip where no page title bar draws one: a transparent band of the title bar's height
 * that moves the installed app's window and zooms it on a double click. Only the app draws it.
 * It lies over a screen with no bar and no rail (first run, a folder still opening, a terminal state), which
 * keeps its controls out of the band: it also holds the macOS window buttons.
 */
export function TitleBarDragStrip() {
  const desktop = useSyncExternalStore(subscribeToRuntime, isDesktopShell, notDesktopBeforeHydration);
  if (!desktop) return null;
  return (
    <div
      aria-hidden
      data-tauri-drag-region=""
      data-testid="title-bar-drag-strip"
      className="fixed inset-x-0 top-0 z-10 h-[var(--app-title-bar-height)]"
    />
  );
}
