import { useEffect, useRef, useState, type RefObject } from 'react';
import { createFrameLoop } from '@/shared/lib/scheduling/frame-loop';
import { TOAST_FLOOR_MAX_SHARE } from './toast-walls';

/** The card's own gap from the window's right edge and from whatever it steps aside for. */
export const SEAT_GUTTER_PX = 16;

/** Air between the card and the line of controls it stands above. */
const SEAT_FLOOR_GAP_PX = 8;

/** A wall that faded and set `aria-hidden` keeps its box but no longer takes the corner. */
function standing(element: HTMLElement): boolean {
  if (element.closest('[aria-hidden="true"]')) return false;
  const style = window.getComputedStyle(element);
  return style.visibility !== 'hidden' && Number.parseFloat(style.opacity) > 0.05;
}

/** How far `translate` on the element and its ancestors moves it from where it is laid out. */
function translatedPx(element: Element) {
  let x = 0;
  let y = 0;
  for (let node: Element | null = element; node; node = node.parentElement) {
    const [dx = '0', dy = '0'] = (getComputedStyle(node).translate || 'none').split(' ');
    if (dx === 'none') continue;
    x += Number.parseFloat(dx) || 0;
    y += Number.parseFloat(dy) || 0;
  }
  return { x, y };
}

/** The box an element is laid out in, without the translate its entry or a lift draws it at for now. */
export function restingBox(element: Element) {
  const box = element.getBoundingClientRect();
  const shift = translatedPx(element);
  return { left: box.left - shift.x, right: box.right - shift.x, top: box.top - shift.y, bottom: box.bottom - shift.y };
}

interface CornerSeat {
  probe: RefObject<HTMLSpanElement | null>;
  /** px the card stands left of its corner. */
  shiftPx: number;
  /** px the card stands above its corner. */
  risePx: number;
}

/**
 * Where a card of the bottom-right corner stands: left of `--app-toast-right-offset` and each standing
 * right wall in the seat's own frame (no room beside a wall keeps the corner), and above each floor
 * wall it would lie on, whose controls it must not cover. O(nodes in that frame) per changed frame.
 */
export function useCornerSeat(active: boolean, card: RefObject<HTMLElement | null>): CornerSeat {
  const probe = useRef<HTMLSpanElement | null>(null);
  const [seat, setSeat] = useState({ shiftPx: 0, risePx: 0 });
  useEffect(() => {
    if (!active || typeof ResizeObserver === 'undefined') return undefined;
    const frames = createFrameLoop(() => { measure(); });
    const observed = new Set<Element>();
    const resize = new ResizeObserver(() => schedule());
    // The seat's siblings in the shell frame hold every route's docks; portals never declare walls.
    const frameRoot = card.current?.parentElement?.parentElement ?? document.body;
    const measure = () => {
      const viewport = document.documentElement.clientWidth || window.innerWidth;
      const cardWidth = card.current?.offsetWidth ?? 0;
      let inset = Math.max(0, (probe.current?.offsetWidth ?? SEAT_GUTTER_PX) - SEAT_GUTTER_PX);
      const floors: DOMRect[] = [];
      for (const wall of frameRoot.querySelectorAll<HTMLElement>('[data-toast-wall="right"], [data-toast-wall="bottom"]')) {
        if (wall === card.current) continue;
        if (!observed.has(wall)) {
          observed.add(wall);
          resize.observe(wall);
        }
        if (!standing(wall)) continue;
        const rect = wall.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        if (wall.dataset.toastWall === 'bottom') floors.push(rect);
        else inset = Math.max(inset, viewport - rect.left);
      }
      const room = viewport - inset - SEAT_GUTTER_PX - cardWidth;
      const shiftPx = room >= SEAT_GUTTER_PX ? Math.round(inset) : 0;
      const right = viewport - SEAT_GUTTER_PX - shiftPx;
      const bottom = card.current ? restingBox(card.current).bottom : 0;
      const highest = window.innerHeight * (1 - TOAST_FLOOR_MAX_SHARE);
      const risePx = floors.reduce((rise, floor) => {
        const under = floor.left < right && floor.right > right - cardWidth && floor.top >= highest;
        return under ? Math.max(rise, Math.round(bottom - floor.top + SEAT_FLOOR_GAP_PX)) : rise;
      }, 0);
      setSeat((now) => (now.shiftPx === shiftPx && now.risePx === risePx ? now : { shiftPx, risePx }));
    };
    function schedule() {
      frames.request();
    }
    if (probe.current) resize.observe(probe.current);
    schedule();
    const mutations = new MutationObserver(schedule);
    mutations.observe(frameRoot, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-toast-wall', 'aria-hidden', 'class'],
    });
    window.addEventListener('resize', schedule);
    return () => {
      frames.stop();
      resize.disconnect();
      mutations.disconnect();
      window.removeEventListener('resize', schedule);
    };
  }, [active, card]);
  return { probe, ...seat };
}

/** The seat as the card's own style, and nothing while it keeps its corner. */
export function seatTranslate({ shiftPx, risePx }: Pick<CornerSeat, 'shiftPx' | 'risePx'>): { translate: string } | undefined {
  return shiftPx > 0 || risePx > 0 ? { translate: `${-shiftPx}px ${-risePx}px` } : undefined;
}
