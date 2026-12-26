/**
 * How much width something docked on the right has taken; floating surfaces describing the map must
 * stop that far short of the viewport edge. Read from a CSS variable each dock writes on the document
 * root (`use-topology-agent-orchestration.tsx`, `use-library-home.ts`), since threading the React state
 * through the map renderer is broad wiring. Any custom property written there restyles every element.
 */

export const RIGHT_DOCK_WIDTH_VAR = '--app-right-dock-width';

/**
 * The room the shell takes from the right of every page but the map for what stands beside it; the page
 * then folds by the width it is left (`@max-fold/page`, `usePageFolds`).
 */
export const PAGE_RIGHT_ROOM_VAR = '--app-page-right-room';

/** The room a page's title bar keeps free at its end for what the shell stands on it. */
export const TITLE_BAR_END_ROOM_VAR = '--app-title-bar-end-room';

function rightDockWidth(): number {
  if (typeof window === 'undefined' || typeof document === 'undefined') return 0;
  const raw = window
    .getComputedStyle(document.documentElement)
    .getPropertyValue(RIGHT_DOCK_WIDTH_VAR);
  const value = Number.parseFloat(raw);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * The right-hand wall a floating surface must not cross: viewport width minus the dock, never below 0.
 * A dock reported wider than the viewport is a failed measurement, and no wall beats a negative one.
 */
export function floatingRightBound(viewportWidth: number, dockWidth: number): number {
  if (!Number.isFinite(viewportWidth) || viewportWidth <= 0) return 0;
  if (!Number.isFinite(dockWidth) || dockWidth <= 0) return viewportWidth;
  return Math.max(0, viewportWidth - dockWidth);
}

export function currentFloatingRightBound(): number {
  if (typeof window === 'undefined') return 1920;
  return floatingRightBound(window.innerWidth, rightDockWidth());
}
