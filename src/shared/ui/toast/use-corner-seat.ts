import { useEffect, useRef, type RefObject } from 'react';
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

/**
 * Where a card of the bottom-right corner stands: left of `--app-toast-right-offset` and each standing
 * right wall in the seat's own frame (no room beside a wall keeps the corner), and above each floor
 * wall it would lie on, whose controls it must not cover. O(nodes in that frame) per changed frame.
 * A pressed card stays put until the release: a button that moves out from under the pointer gets
 * no click. The seat is written to the card as it is measured, so no press falls in between.
 * Returns the ref of the span that measures `--app-toast-right-offset`.
 */
export function useCornerSeat(active: boolean, card: RefObject<HTMLElement | null>): RefObject<HTMLSpanElement | null> {
  const probe = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    const seated = card.current;
    if (!active || !seated || typeof ResizeObserver === 'undefined') return undefined;
    const frames = createFrameLoop(() => { measure(); });
    const observed = new Set<Element>();
    const resize = new ResizeObserver(() => schedule());
    // The seat's siblings in the shell frame hold every route's docks; portals never declare walls.
    const frameRoot = seated.parentElement?.parentElement ?? document.body;
    let pressed = false;
    let glides: Animation[] = [];
    const measure = () => {
      if (pressed) return;
      const viewport = document.documentElement.clientWidth || window.innerWidth;
      const cardWidth = seated.offsetWidth;
      let inset = Math.max(0, (probe.current?.offsetWidth ?? SEAT_GUTTER_PX) - SEAT_GUTTER_PX);
      const floors: DOMRect[] = [];
      for (const wall of frameRoot.querySelectorAll<HTMLElement>('[data-toast-wall="right"], [data-toast-wall="bottom"]')) {
        if (wall === seated) continue;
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
      const { bottom } = restingBox(seated);
      const highest = window.innerHeight * (1 - TOAST_FLOOR_MAX_SHARE);
      const risePx = floors.reduce((rise, floor) => {
        const under = floor.left < right && floor.right > right - cardWidth && floor.top >= highest;
        return under ? Math.max(rise, Math.round(bottom - floor.top + SEAT_FLOOR_GAP_PX)) : rise;
      }, 0);
      const translate = shiftPx > 0 || risePx > 0 ? `${-shiftPx}px ${-risePx}px` : '';
      if (seated.style.translate !== translate) seated.style.translate = translate;
    };
    const press = (event: PointerEvent) => {
      if (event.button !== 0) return;
      pressed = true;
      glides = typeof seated.getAnimations === 'function'
        ? seated.getAnimations().filter((glide) => glide instanceof CSSTransition && glide.transitionProperty === 'translate')
        : [];
      for (const glide of glides) {
        const { currentTime } = glide;
        glide.pause();
        // A pause alone takes hold some frames later; setting the time ends that wait.
        glide.currentTime = currentTime;
      }
    };
    const release = () => {
      if (!pressed) return;
      pressed = false;
      for (const glide of glides) glide.play();
      schedule();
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
    seated.addEventListener('pointerdown', press);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    return () => {
      release();
      frames.stop();
      resize.disconnect();
      mutations.disconnect();
      window.removeEventListener('resize', schedule);
      seated.removeEventListener('pointerdown', press);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
    };
  }, [active, card]);
  return probe;
}
