import { useEffect, useEffectEvent, type RefObject } from 'react';

import { holdFor, type CancelDelay } from '@/shared/lib/scheduling/delays';

import { afterRestMove, nextRestMove, POINTER_PEACE_PX, restBegins, TYPING_PAUSE_MS, type RestMove } from '../model/rest-life';

/** Small movements while nothing happens: one timer at a time, and no frame between two of them. */
export function useRestLife(isAtRest: boolean, figureRef: RefObject<HTMLElement | null>, onMove: (move: RestMove) => void): void {
  const move = useEffectEvent(onMove);
  useEffect(() => {
    if (!isAtRest) return;
    let typedAt = -Infinity;
    let pointer: { x: number; y: number } | null = null;
    let cancel: CancelDelay = () => {};
    let rest = restBegins(Date.now());
    const typed = () => {
      typedAt = Date.now();
    };
    const pointed = (event: PointerEvent) => {
      pointer = { x: event.clientX, y: event.clientY };
    };
    const mayMove = () => {
      if (document.visibilityState === 'hidden' || !document.hasFocus() || Date.now() - typedAt < TYPING_PAUSE_MS) return false;
      const box = figureRef.current?.parentElement?.getBoundingClientRect();
      if (!box) return false;
      return !pointer || Math.hypot(pointer.x - (box.left + box.width / 2), pointer.y - (box.top + box.height / 2)) >= POINTER_PEACE_PX;
    };
    const plan = () => {
      const next = nextRestMove(rest, Date.now(), Math.random());
      cancel = holdFor(() => {
        if (mayMove()) {
          move(next.move);
          rest = afterRestMove(rest, next.move, Date.now());
        }
        plan();
      }, next.afterMs);
    };
    plan();
    window.addEventListener('keydown', typed, true);
    window.addEventListener('pointermove', pointed, { passive: true });
    return () => {
      cancel();
      window.removeEventListener('keydown', typed, true);
      window.removeEventListener('pointermove', pointed);
    };
  }, [isAtRest, figureRef]);
}
