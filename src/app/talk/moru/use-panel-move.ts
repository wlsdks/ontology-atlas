import { useLayoutEffect, useRef, type RefObject } from 'react';

import { PANEL_MOVE_MS } from '@/shared/config/agent/agent-panel';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { keepSlide, slideX, slidBy, slideOf } from '@/shared/motion/slide';
import type { PanelMove, PanelPress, TalkScreens } from '@/widgets/agent-talk-panel';

const REDUCED_FADE_MS = 120;

const SURFACE = '[data-agent-dock-surface]';
/** The talk stands beside the page, not in it. */
const TALK = '[data-app-talk]';

/** What slides, and how far. */
export interface MovedPanel {
  element: HTMLElement;
  width: number;
}

/** The figure's part of the movement; null while he is off the screen or not loaded. */
export interface MoruInHand {
  /** Starts his way and returns how long the panel moves with him. */
  go: (to: 'seat' | 'place', press: PanelPress) => number;
}

const surfaceOfTheTalk = (isOpen: boolean) =>
  document.querySelector<HTMLElement>(isOpen ? `${TALK} [data-dock-frame="open"] ${SURFACE}` : `${TALK} [data-agent-dock-frame] ${SURFACE}`)
  ?? document.querySelector<HTMLElement>(`${TALK} ${SURFACE}`);

/**
 * Opens and hides the talk's panel as one movement. It lies over the screen, whose layout is at its end
 * at once: what the person sees travels there by `transform`, the panel here, Moru by his own way, and
 * what the screen has at that edge as `onMoves` tells it.
 */
export function usePanelMove({ screens, isOnShow, isOpen, width, moruRef, onMoves, panelOf = null }: {
  screens: Pick<TalkScreens, 'wasOpenOnArrival' | 'takePress'>;
  isOnShow: boolean;
  isOpen: boolean;
  width: number;
  moruRef: RefObject<MoruInHand | null>;
  onMoves: (move: PanelMove) => void;
  /** The panel of a page's own conversation, in place of the app's. */
  panelOf?: (() => MovedPanel | null) | null;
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
    const { element: surface, width: way } = panelOf?.() ?? { element: panelOf ? null : surfaceOfTheTalk(isOpen), width };
    const isArriving = before.current === null;
    const was = before.current ?? { isOpen: screens.wasOpenOnArrival(), width };
    before.current = { isOpen, width };
    if (was.isOpen === isOpen) {
      // The end of an earlier hide still holds the panel out of sight on a page left and come back to.
      if (isOpen && isArriving && surface) slideOf(surface)?.cancel();
      if (isOpen && was.width !== width) latestOnMoves.current({ kind: 'resizes', takesFromRight: width - was.width, durationMs: 0, isSeen: false });
      return;
    }
    const press = screens.takePress();
    const isTurning = surface !== null && slideOf(surface)?.playState === 'running';
    const slid = surface ? slidBy(surface) : 0;
    const durationMs = moruRef.current?.go(isOpen ? 'seat' : 'place', press) ?? PANEL_MOVE_MS;
    if (press === 'stands' && isOpen) {
      if (surface) slideOf(surface)?.cancel();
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
    slideX(surface, { from: isTurning ? slid : isOpen ? way : 0, to: isOpen ? 0 : way, durationMs, shows: isOpen ? 'throughout' : 'untilItsEnd' });
  }, [isOnShow, isOpen, width, moruRef, panelOf, screens, reducedMotion]);
}
