import type { PageHole, PagePlace } from '@/shared/contract/web-tab';

/** What of Atlas stands over a page for a moment, while the page stays live around it. A surface with a mark of its own needs no `data-over-page`. */
const OVER = '[data-transient-surface], [data-sonner-toast], [role="tooltip"], [role="alert"], [role="alertdialog"], [aria-modal="true"], .app-update-card, [data-over-page]';
/** What dims or moves the whole page: a dialog with its scrim, and an edge under the person's hand. */
const OVER_ALL = '[aria-modal="true"], [data-transient-surface="sheet"], [role="separator"][data-dragging="true"]';

/** Whether it is part of what stands over a page for a moment. */
export const isOverPage = (element: Element): boolean => element.closest(OVER) !== null;

const isDrawn = (element: Element): boolean => {
  const { width, height } = element.getBoundingClientRect();
  if (width === 0 || height === 0) return false;
  const { visibility, opacity } = getComputedStyle(element);
  return visibility !== 'hidden' && opacity !== '0';
};

const radiusOf = (element: Element): number => Math.round(Number.parseFloat(getComputedStyle(element).borderBottomLeftRadius) || 0);

/** Whether a picture of the page has to stand in for it, so that Atlas can draw over all of it. */
export const isWhollyCovered = (): boolean => [...document.querySelectorAll(OVER_ALL)].some(isDrawn);

/** In whole points, as the window counts them; an edge that falls between two is drawn outwards, so no line of the page shows beside a menu. */
function holeIn(seat: DOMRect, element: Element): PageHole | null {
  const { left, top, right, bottom } = element.getBoundingClientRect();
  if (left >= seat.right || right <= seat.left || top >= seat.bottom || bottom <= seat.top) return null;
  const [x, y] = [Math.floor(left - seat.left), Math.floor(top - seat.top)];
  return { x, y, width: Math.ceil(right - seat.left) - x, height: Math.ceil(bottom - seat.top) - y, radius: radiusOf(element) };
}

/** Where the page stands now, with a hole for each surface of Atlas over it. The lower corners are those of the area it fills. */
export function placeOf(stage: Element): PagePlace {
  const seat = stage.getBoundingClientRect();
  const [x, y] = [Math.round(seat.left), Math.round(seat.top)];
  const area = stage.closest('[data-area]');
  const fillsArea = area !== null && Math.abs(area.getBoundingClientRect().bottom - seat.bottom) < 1;
  return {
    x,
    y,
    width: Math.max(0, Math.round(seat.right) - x),
    height: Math.max(0, Math.round(seat.bottom) - y),
    radius: fillsArea ? radiusOf(area) : 0,
    holes: [...document.querySelectorAll(OVER)].filter((element) => !stage.contains(element) && isDrawn(element)).flatMap((element) => holeIn(seat, element) ?? []).slice(0, 32),
  };
}
