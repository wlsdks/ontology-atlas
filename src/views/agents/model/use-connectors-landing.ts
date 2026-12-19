import { useEffect, useRef } from 'react';

const CONNECTORS_TARGET = '#mcp-connectors';
const CONNECTORS_FOCUS = '#mcp-connectors [data-testid="connectors-add-open"]';
/** What a person does to move the page themselves; the landing yields to it. */
const PERSON_SCROLLS = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;

/**
 * Brings `?mcp=connectors` to the outside MCP servers once the tab has the facts that place them.
 * It moves `app-shell-body-slot`, not `scrollIntoView`, which also scrolls an `overflow-y: hidden`
 * ancestor nothing can scroll back. It is re-applied whenever the content above resizes, until the
 * person scrolls, presses a key or the pointer, so it never fights their own scrolling.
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
    if (movesFocus) document.querySelector<HTMLElement>(CONNECTORS_FOCUS)?.focus({ preventScroll: true });
    const target = document.querySelector<HTMLElement>(CONNECTORS_TARGET);
    const slot = target?.closest<HTMLElement>('[data-testid="app-shell-body-slot"]');
    if (!target || !slot) return;
    const land = () => {
      const delta = target.getBoundingClientRect().top - slot.getBoundingClientRect().top;
      if (Math.abs(delta) >= 1) slot.scrollTop += delta;
    };
    land();
    if (typeof ResizeObserver === 'undefined') return;
    // Facts that load above the servers move them; each resize re-lands until the person takes over.
    const observer = new ResizeObserver(land);
    for (const child of Array.from(slot.children)) observer.observe(child);
    observer.observe(slot);
    const stop = () => {
      observer.disconnect();
      for (const type of PERSON_SCROLLS) window.removeEventListener(type, stop, true);
    };
    for (const type of PERSON_SCROLLS) window.addEventListener(type, stop, { capture: true, passive: true });
    return stop;
  }, [lands, ready, movesFocus]);
}
