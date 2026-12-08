/** No free chip-anchored room exists, so the layering over the scrim is deliberate. */
interface PlacementRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface SwitcherPlacementInput {
  trigger: PlacementRect;
  /** The band the chip stands in: the title bar, or the chip itself on a map's chrome. */
  band: PlacementRect;
  viewport: { width: number; height: number };
  width: number;
  maxHeight: number;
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
const SWITCHER_VIEWPORT_INSET = 16;

/** The popover drops from the chip's left edge, one gap under the band it stands in. */
export function placeSwitcher(input: SwitcherPlacementInput): SwitcherPlacement {
  const { trigger, band, viewport } = input;
  const left = Math.round(trigger.left);
  const scrimTop = Math.round(Math.max(trigger.bottom, band.bottom));
  const top = scrimTop + SWITCHER_GAP;
  const width = Math.max(0, Math.min(input.width, viewport.width - SWITCHER_VIEWPORT_INSET - left));
  const maxHeight = Math.max(0, Math.min(input.maxHeight, viewport.height - SWITCHER_VIEWPORT_INSET - top));
  return { left, top, width, maxHeight, scrimTop };
}

export function measureSwitcherPlacement(
  trigger: HTMLElement,
  preferred: { width: number; maxHeight: number },
): SwitcherPlacement {
  const triggerRect = trigger.getBoundingClientRect();
  const bandElement = trigger.closest('[data-page-header-bar]');
  return placeSwitcher({
    trigger: triggerRect,
    band: bandElement ? bandElement.getBoundingClientRect() : triggerRect,
    viewport: { width: window.innerWidth, height: window.innerHeight },
    ...preferred,
  });
}
