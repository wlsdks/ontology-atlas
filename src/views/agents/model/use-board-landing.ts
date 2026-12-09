import { useEffect, useRef } from 'react';

/** Bounded, so re-applying the scroll never fights a person's own scrolling. */
const SETTLE_FRAMES = 30;

const LANDING_TARGET = {
  /* The first config one press writes. */
  connect: '[data-testid^="agents-lane-mcp-"] button[data-state]',
  connectors: '#mcp-connectors',
} as const;

const LANDING_FOCUS = {
  connect: LANDING_TARGET.connect,
  connectors: '#mcp-connectors [data-testid="connectors-add-open"]',
} as const;

/**
 * Brings a deep link's landing into view once the board has the facts that place it: an old
 * `?tab=mcp` link on the first connect press, `?mcp=connectors` on that card. It moves
 * `app-shell-body-slot`, not `scrollIntoView`, which also scrolls an `overflow-y: hidden`
 * ancestor nothing can scroll back; it is re-applied each frame until the delta is zero.
 */
export function useBoardLanding(
  landing: 'connect' | 'connectors' | null,
  boardReady: boolean,
  connectorsReady: boolean,
  /** False while something else owns focus (an open dialog): the landing then only scrolls. */
  movesFocus: boolean,
) {
  const landedRef = useRef(false);
  const ready = landing === 'connectors' ? boardReady && connectorsReady : boardReady;
  useEffect(() => {
    if (!landing || !ready || landedRef.current) return;
    landedRef.current = true;
    let frame = 0;
    let framesLeft = SETTLE_FRAMES;
    if (movesFocus) document.querySelector<HTMLElement>(LANDING_FOCUS[landing])?.focus({ preventScroll: true });
    const step = () => {
      const target = document.querySelector<HTMLElement>(LANDING_TARGET[landing]);
      const slot = target?.closest<HTMLElement>('[data-testid="app-shell-body-slot"]');
      if (!target || !slot) return;
      const box = target.getBoundingClientRect();
      const slotBox = slot.getBoundingClientRect();
      /* A connect press already in view stays put; the connectors card always comes to the top. */
      const inView = box.bottom <= slotBox.bottom && box.top >= slotBox.top;
      const delta = landing === 'connect' && inView ? 0 : box.top - slotBox.top;
      if (Math.abs(delta) < 1) return;
      slot.scrollTop += delta;
      framesLeft -= 1;
      if (framesLeft > 0) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [landing, ready, movesFocus]);
}
