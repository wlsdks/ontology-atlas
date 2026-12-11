import { useEffect, useRef } from 'react';

/** Bounded, so re-applying the scroll never fights a person's own scrolling. */
const SETTLE_FRAMES = 30;

const CONNECTORS_TARGET = '#mcp-connectors';
const CONNECTORS_FOCUS = '#mcp-connectors [data-testid="connectors-add-open"]';

/**
 * Brings `?mcp=connectors` to the outside MCP servers once the tab has the facts that place them.
 * It moves `app-shell-body-slot`, not `scrollIntoView`, which also scrolls an `overflow-y: hidden`
 * ancestor nothing can scroll back; it is re-applied each frame until the delta is zero.
 */
export function useConnectorsLanding(
  lands: boolean,
  ready: boolean,
  /** False while something else owns focus (an open dialog): the landing then only scrolls. */
  movesFocus: boolean,
) {
  const landedRef = useRef(false);
  useEffect(() => {
    if (!lands || !ready || landedRef.current) return;
    landedRef.current = true;
    let frame = 0;
    let framesLeft = SETTLE_FRAMES;
    if (movesFocus) document.querySelector<HTMLElement>(CONNECTORS_FOCUS)?.focus({ preventScroll: true });
    const step = () => {
      const target = document.querySelector<HTMLElement>(CONNECTORS_TARGET);
      const slot = target?.closest<HTMLElement>('[data-testid="app-shell-body-slot"]');
      if (!target || !slot) return;
      const delta = target.getBoundingClientRect().top - slot.getBoundingClientRect().top;
      if (Math.abs(delta) < 1) return;
      slot.scrollTop += delta;
      framesLeft -= 1;
      if (framesLeft > 0) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [lands, ready, movesFocus]);
}
