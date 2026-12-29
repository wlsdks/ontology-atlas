/** No free chip-anchored room exists, so the layering over the scrim is deliberate. */
interface PlacementRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface SwitcherPlacementInput {
  trigger: PlacementRect;
  /** The band the chip stands in: the title bar, the map's command bar, or the chip itself. */
  band: PlacementRect;
  /**
   * A segment inside a chrome bar drops the popover from the bar's left edge, one
   * `SWITCHER_BAR_GAP` under it; a title-bar chip drops from its own edge.
   */
  fromBandEdge?: boolean;
  viewport: { width: number; height: number };
  width: number;
  maxHeight: number;
  /** The window's title bar, which the scrim never cuts, whatever the chip stands in. */
  titleBarHeight?: number;
}

export interface SwitcherPlacement {
  left: number;
  top: number;
  width: number;
  maxHeight: number;
  /** The scrim starts under the band, so the chip that opened the popover stays in view. */
  scrimTop: number;
}

export const SWITCHER_GAP = 4;
/** The map's transient surfaces hang 8px under the chrome bar that opened them. */
export const SWITCHER_BAR_GAP = 8;
const SWITCHER_VIEWPORT_INSET = 16;

/** The popover drops from the chip's left edge, one gap under the band it stands in. */
export function placeSwitcher(input: SwitcherPlacementInput): SwitcherPlacement {
  const { trigger, band, viewport, fromBandEdge = false, titleBarHeight = 0 } = input;
  const left = Math.round(fromBandEdge ? band.left : trigger.left);
  const bandBottom = Math.round(Math.max(trigger.bottom, band.bottom));
  const scrimTop = Math.max(bandBottom, titleBarHeight);
  const top = bandBottom + (fromBandEdge ? SWITCHER_BAR_GAP : SWITCHER_GAP);
  const width = Math.max(0, Math.min(input.width, viewport.width - SWITCHER_VIEWPORT_INSET - left));
  const maxHeight = Math.max(0, Math.min(input.maxHeight, viewport.height - SWITCHER_VIEWPORT_INSET - top));
  return { left, top, width, maxHeight, scrimTop };
}

export function measureSwitcherPlacement(
  trigger: HTMLElement,
  preferred: { width: number; maxHeight: number },
): SwitcherPlacement {
  const triggerRect = trigger.getBoundingClientRect();
  const chromeBar = trigger.closest('[data-chrome-group]');
  const bandElement = chromeBar ?? trigger.closest('[data-page-header-bar]');
  const titleBarHeight = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--app-title-bar-height')) || 0;
  return placeSwitcher({
    titleBarHeight,
    trigger: triggerRect,
    band: bandElement ? bandElement.getBoundingClientRect() : triggerRect,
    fromBandEdge: chromeBar !== null,
    viewport: { width: window.innerWidth, height: window.innerHeight },
    ...preferred,
  });
}
