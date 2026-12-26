import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react';

import type { Point } from '@/features/moru';
import { PANEL_MOVE_MS } from '@/shared/config/agent/agent-panel';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { MOTION_EASE } from '@/shared/motion/tokens';
import { tellMapRoomMoves } from '@/widgets/ontology-map';

const REDUCED_FADE_MS = 120;
const EASING = `cubic-bezier(${MOTION_EASE.join(', ')})`;

const SURFACE = '[data-agent-dock-surface]';
/** The talk stands beside the page, not in it. */
const TALK = '[data-app-talk]';
/** What stands at the map's right and goes with its edge. The tool row's end also gives half its inset back. */
const TOOL_ROW_END = '[data-toolbar-right-column]';
const KEEPS_TO_THE_EDGE = '[data-testid="map-camera-line"], [data-fixed-surface-role="selected-node-inspector"]';
const LEGEND = '[data-testid="map-legend"]';

/** Where he sits from the panel's corner while its header is still loading. */
const SEAT_IN_PANEL: Point = { x: 31, y: 94 };
const FEET_UNDER_FACE = 11;

/** `flies`: he himself or the header's face was pressed. `turns`: only a flight under way turns round. `cuts`: he is there next frame. */
export type DockPress = 'flies' | 'turns' | 'cuts';

/** The figure's part of the movement; null while he is off the screen or not loaded. */
export interface MoruInHand {
  /** Starts his way and returns how long the panel moves with him. */
  go: (to: 'seat' | 'place', press: DockPress, seat: Point) => number;
}

const slidBy = (element: Element) => new DOMMatrixReadOnly(getComputedStyle(element).transform).m41;
const moves = new WeakMap<Element, Animation>();

/** Moves `element` by `transform` alone from where it is drawn, or from `from` when it was still, to `to`. */
function slide(element: HTMLElement, { from, to, durationMs, stays = false }: { from: number; to: number; durationMs: number; stays?: boolean }) {
  moves.get(element)?.cancel();
  const isSurface = element.matches(SURFACE);
  const shown = isSurface ? { opacity: 1, visibility: 'visible' } : {};
  const animation = element.animate(
    [{ transform: `translateX(${from}px)`, ...shown }, { transform: `translateX(${to}px)`, ...shown, ...(isSurface && stays ? { visibility: 'hidden' } : {}) }],
    { duration: durationMs, easing: EASING, fill: stays ? 'forwards' : 'none' },
  );
  moves.set(element, animation);
}

/**
 * Opens and hides the map's talk panel as one movement. The panel lies over the map, so the canvas
 * keeps its size: the layout is at its end at once, and what the person sees travels there by
 * `transform`, the map by its camera, and Moru, where he stands, by his own way.
 * Returns how a press says what kind it is, right before it opens or hides the panel.
 */
export function useDockMove({ pageRef, isOpen: isWantedOpen, dockWidth, moruRef }: {
  pageRef: RefObject<HTMLElement | null>;
  isOpen: boolean;
  dockWidth: number;
  moruRef: RefObject<MoruInHand | null>;
}): (press: DockPress) => void {
  // The talk is drawn from what this page's own commit offers it, so its surface is there one commit later, before any paint.
  const [isOpen, setOpen] = useState(isWantedOpen);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the second commit is the point
  useLayoutEffect(() => setOpen(isWantedOpen), [isWantedOpen]);
  const reducedMotion = usePrefersReducedMotion();
  const pressRef = useRef<DockPress>('cuts');
  const before = useRef({ isOpen, dockWidth });

  useLayoutEffect(() => {
    const was = before.current;
    before.current = { isOpen, dockWidth };
    const page = pageRef.current;
    if (!page) return;
    if (was.isOpen === isOpen) {
      // Dragged wider or narrower: the map follows the hand.
      if (isOpen && was.dockWidth !== dockWidth) tellMapRoomMoves({ durationMs: 0, takesFromRight: dockWidth - was.dockWidth });
      return;
    }
    const press = pressRef.current;
    pressRef.current = 'cuts';
    const surface = document.querySelector<HTMLElement>(isOpen ? `${TALK} [data-dock-frame="open"] ${SURFACE}` : `${TALK} [data-agent-dock-frame] ${SURFACE}`)
      ?? document.querySelector<HTMLElement>(`${TALK} ${SURFACE}`);
    const isTurning = surface !== null && moves.get(surface)?.playState === 'running';
    const slid = surface ? slidBy(surface) : 0;
    const durationMs = moruRef.current?.go(isOpen ? 'seat' : 'place', press, seatOf(surface, slid)) ?? PANEL_MOVE_MS;
    tellMapRoomMoves({ durationMs: reducedMotion ? 0 : durationMs, takesFromRight: isOpen ? dockWidth : -dockWidth });
    if (!surface || typeof surface.animate !== 'function') return;
    if (reducedMotion) {
      moves.get(surface)?.cancel();
      moves.set(surface, surface.animate({ opacity: isOpen ? [0, 1] : [1, 0], visibility: ['visible', isOpen ? 'visible' : 'hidden'] }, { duration: REDUCED_FADE_MS, fill: isOpen ? 'none' : 'forwards' }));
      return;
    }
    slide(surface, { from: isTurning ? slid : isOpen ? dockWidth : 0, to: isOpen ? 0 : dockWidth, durationMs, stays: !isOpen });
    const toolRowInset = Number.parseFloat(getComputedStyle(page).getPropertyValue('--chrome-inset')) / 2 || 0;
    const follow = (element: HTMLElement, reach: number) => {
      const zoom = (element as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom ?? 1;
      const now = moves.get(element)?.playState === 'running' ? slidBy(element) : 0;
      slide(element, { from: now + (isOpen ? reach : -reach) / zoom, to: 0, durationMs });
    };
    for (const end of page.querySelectorAll<HTMLElement>(TOOL_ROW_END)) follow(end, dockWidth - toolRowInset);
    for (const bar of page.querySelectorAll<HTMLElement>(KEEPS_TO_THE_EDGE)) follow(bar, dockWidth);
    // On the way out the legend is wide again before the camera's line has left its room.
    if (!isOpen) page.querySelector<HTMLElement>(LEGEND)?.animate({ opacity: [0, 0, 1], offset: [0, 0.67, 1] }, { duration: durationMs });
  }, [isOpen, dockWidth, moruRef, pageRef, reducedMotion]);

  return useCallback((press) => {
    pressRef.current = press;
  }, []);
}

/** The header face's feet at the panel's rest, whatever part of its way the panel is on. */
function seatOf(surface: HTMLElement | null, slid: number): Point {
  if (!surface) return { x: window.innerWidth - SEAT_IN_PANEL.x, y: SEAT_IN_PANEL.y };
  const face = surface.querySelector('[data-agent-dock-seat]')?.getBoundingClientRect();
  if (face && face.width > 0) return { x: Math.round(face.left - slid + face.width / 2), y: Math.round(face.top + face.height / 2 + FEET_UNDER_FACE) };
  const panel = surface.getBoundingClientRect();
  return { x: Math.round(panel.left - slid + SEAT_IN_PANEL.x), y: Math.round(panel.top + SEAT_IN_PANEL.y) };
}
