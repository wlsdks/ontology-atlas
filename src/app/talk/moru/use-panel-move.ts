import { useLayoutEffect, useRef, type RefObject } from 'react';

import type { Point } from '@/features/moru';
import { PANEL_MOVE_MS } from '@/shared/config/agent/agent-panel';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { keepSlide, slideX, slidBy, slideOf } from '@/shared/motion/slide';
import type { PanelMove, PanelPress, TalkScreens } from '@/widgets/acp-chat-panel';

const REDUCED_FADE_MS = 120;

const SURFACE = '[data-agent-dock-surface]';
/** The talk stands beside the page, not in it. */
const TALK = '[data-app-talk]';
/** Where he sits from the panel's corner while its header is still loading. */
const SEAT_IN_PANEL: Point = { x: 31, y: 94 };
const FEET_UNDER_FACE = 11;

/** The figure's part of the movement; null while he is off the screen or not loaded. */
export interface MoruInHand {
  /** Starts his way and returns how long the panel moves with him. */
  go: (to: 'seat' | 'place', press: PanelPress, seat: Point) => number;
}

/**
 * Opens and hides the talk's panel as one movement. It lies over the screen, whose layout is at its end
 * at once: what the person sees travels there by `transform`, the panel here, Moru by his own way, and
 * what the screen has at that edge as `onMoves` tells it.
 */
export function usePanelMove({ screens, isOnShow, isOpen, width, moruRef, onMoves }: {
  screens: Pick<TalkScreens, 'wasOpenOnArrival' | 'takePress'>;
  isOnShow: boolean;
  isOpen: boolean;
  width: number;
  moruRef: RefObject<MoruInHand | null>;
  onMoves: (move: PanelMove) => void;
}): void {
  const reducedMotion = usePrefersReducedMotion();
  // This code comes after the first paint, and a press before that opened the panel already.
  const before = useRef<{ isOpen: boolean; width: number } | null>(null);
  const latestOnMoves = useRef(onMoves);
  useLayoutEffect(() => {
    latestOnMoves.current = onMoves;
  });

  useLayoutEffect(() => {
    if (!isOnShow) {
      before.current = null;
      return;
    }
    const was = before.current ?? { isOpen: screens.wasOpenOnArrival(), width };
    before.current = { isOpen, width };
    if (was.isOpen === isOpen) {
      if (isOpen && was.width !== width) latestOnMoves.current({ kind: 'resizes', takesFromRight: width - was.width, durationMs: 0, isSeen: false });
      return;
    }
    const press = screens.takePress();
    const surface = document.querySelector<HTMLElement>(isOpen ? `${TALK} [data-dock-frame="open"] ${SURFACE}` : `${TALK} [data-agent-dock-frame] ${SURFACE}`)
      ?? document.querySelector<HTMLElement>(`${TALK} ${SURFACE}`);
    const isTurning = surface !== null && slideOf(surface)?.playState === 'running';
    const slid = surface ? slidBy(surface) : 0;
    const durationMs = moruRef.current?.go(isOpen ? 'seat' : 'place', press, seatOf(surface, slid)) ?? PANEL_MOVE_MS;
    if (press === 'stands' && isOpen) {
      latestOnMoves.current({ kind: 'opens', takesFromRight: width, durationMs: 0, isSeen: false });
      return;
    }
    const canMove = surface !== null && typeof surface.animate === 'function';
    latestOnMoves.current({ kind: isOpen ? 'opens' : 'hides', takesFromRight: isOpen ? width : -width, durationMs: reducedMotion ? 0 : durationMs, isSeen: canMove && !reducedMotion });
    if (!canMove) return;
    if (reducedMotion) {
      slideOf(surface)?.cancel();
      keepSlide(surface, surface.animate({ opacity: isOpen ? [0, 1] : [1, 0], visibility: ['visible', isOpen ? 'visible' : 'hidden'] }, { duration: REDUCED_FADE_MS, fill: isOpen ? 'none' : 'forwards' }));
      return;
    }
    slideX(surface, { from: isTurning ? slid : isOpen ? width : 0, to: isOpen ? 0 : width, durationMs, shows: isOpen ? 'throughout' : 'untilItsEnd' });
  }, [isOnShow, isOpen, width, moruRef, screens, reducedMotion]);
}

/** The header face's feet at the panel's rest, whatever part of its way the panel is on. */
function seatOf(surface: HTMLElement | null, slid: number): Point {
  if (!surface) return { x: window.innerWidth - SEAT_IN_PANEL.x, y: SEAT_IN_PANEL.y };
  const face = surface.querySelector('[data-agent-dock-seat]')?.getBoundingClientRect();
  if (face && face.width > 0) return { x: Math.round(face.left - slid + face.width / 2), y: Math.round(face.top + face.height / 2 + FEET_UNDER_FACE) };
  const panel = surface.getBoundingClientRect();
  return { x: Math.round(panel.left - slid + SEAT_IN_PANEL.x), y: Math.round(panel.top + SEAT_IN_PANEL.y) };
}
