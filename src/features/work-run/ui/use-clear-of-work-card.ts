import { useEffect, useRef, useState } from 'react';

import { useWorkRunSnapshot, workCardHoldsSeat } from '../model/use-work-run';
import { SEAT_GUTTER_PX, restingBox } from '@/shared/ui/toast/use-corner-seat';
import { createFrameLoop } from '@/shared/lib/scheduling/frame-loop';

export const WORK_CARD_ATTRIBUTE = 'data-work-run-card';

/** Where the card lands: its corner moved by the seat's own translate, whatever its glide draws now. */
function landedCardBox(card: HTMLElement) {
  const box = restingBox(card);
  const [x = 0, y = 0] = card.style.translate.split(' ').map((part) => Number.parseFloat(part) || 0);
  return { left: box.left + x, right: box.right + x, top: box.top + y, bottom: box.bottom + y };
}

/**
 * px a centred stack rises so the open card never covers it, and 0 once they no longer meet.
 * `target` names the stack's own box; the caller draws the result as `translate`.
 */
export function useLiftClearOfWorkCard(target: () => HTMLElement | null): number {
  const open = workCardHoldsSeat(useWorkRunSnapshot());
  const [liftPx, setLiftPx] = useState(0);
  const targetRef = useRef(target);
  useEffect(() => {
    targetRef.current = target;
  });
  useEffect(() => {
    if (!open || typeof ResizeObserver === 'undefined') return undefined;
    const frames = createFrameLoop(() => { measure(); });
    const resize = new ResizeObserver(() => schedule());
    // The card or the stack can mount after the card's seat opens: watch for them until both are here.
    const arrivals = new MutationObserver(() => schedule());
    // The card's seat is its own style, which moves with a glide or, under the launch cover, without one.
    const seatMoves = new MutationObserver(() => schedule());
    let watching = false;
    let seatedCard: HTMLElement | null = null;
    const observed = new Set<Element>();
    const observe = (element: Element) => {
      if (observed.has(element)) return;
      observed.add(element);
      resize.observe(element);
    };
    const measure = () => {
      const stack = targetRef.current();
      const card = document.querySelector<HTMLElement>(`[${WORK_CARD_ATTRIBUTE}][data-state="open"]`);
      if (!stack || !card) {
        setLiftPx(0);
        if (!watching) arrivals.observe(document.body, { childList: true, subtree: true });
        watching = true;
        return;
      }
      if (watching) arrivals.disconnect();
      watching = false;
      observe(stack);
      observe(card);
      if (card !== seatedCard) {
        seatMoves.disconnect();
        seatMoves.observe(card, { attributes: true, attributeFilter: ['style'] });
        seatedCard = card;
      }
      const box = restingBox(stack);
      const seat = landedCardBox(card);
      const meets = box.left < seat.right && box.right > seat.left && box.bottom > seat.top;
      setLiftPx(meets ? Math.round(Math.max(0, Math.min(box.bottom - seat.top + SEAT_GUTTER_PX, box.top - SEAT_GUTTER_PX))) : 0);
    };
    function schedule() {
      frames.request();
    }
    schedule();
    window.addEventListener('resize', schedule);
    return () => {
      frames.stop();
      resize.disconnect();
      arrivals.disconnect();
      seatMoves.disconnect();
      window.removeEventListener('resize', schedule);
    };
  }, [open]);
  return open ? liftPx : 0;
}
