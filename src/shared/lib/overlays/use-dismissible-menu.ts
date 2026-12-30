import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

import { useEscapeLayer } from './escape-layers';

export interface DismissibleMenuOptions {
  /** Also close when focus moves outside both regions, as Tab past an edge or a shortcut does. */
  closeOnFocusAway?: boolean;
  /** Back closes it and leaves the page, as it does a dialog. */
  closeOnBack?: boolean;
  /** Where Escape gives the keyboard back to while it holds an element: a key opened the surface over it. */
  returnToRef?: RefObject<HTMLElement | null>;
}

/**
 * A dropdown or popover closes on an outside pointerdown and on Escape, and the keyboard goes back
 * to the control that opened it. One copy, so consumers cannot drift on what
 * `shared/ui/surfaces/transient-surface.ts` keeps uniform.
 */
export function useDismissibleMenu({ closeOnFocusAway = false, closeOnBack = false, returnToRef }: DismissibleMenuOptions = {}) {
  const [open, setOpenInternal] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  /**
   * A second region that counts as inside, for a surface that is not a DOM descendant of its trigger:
   * a portalled popover (needed to escape the rail's stacking context) would otherwise dismiss on the
   * first press inside it. Null for callers that do not portal.
   */
  const surfaceRef = useRef<HTMLElement | null>(null);
  // ESLint's react-hooks/exhaustive-deps cannot track the stability of a useState setter
  // returned as an object method, so the `useCallback` wrapper states it is ref-stable. A
  // setState setter is stable by construction, so there is no functional effect.
  const setOpen = useCallback<typeof setOpenInternal>(
    (next) => setOpenInternal(next),
    [],
  );
  const isInside = useCallback(
    (target: EventTarget | null) =>
      target instanceof Node && Boolean(ref.current?.contains(target) || surfaceRef.current?.contains(target)),
    [],
  );

  /*
   * The control with `aria-expanded` that opened it: the focused one, or the first one in `ref` where
   * the press left it without focus, as WebKit does.
   */
  const openerRef = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const active = document.activeElement;
    openerRef.current =
      active instanceof HTMLElement && active.hasAttribute('aria-expanded') && ref.current?.contains(active)
        ? active
        : ref.current?.querySelector<HTMLElement>('[aria-expanded="true"]') ?? null;
  }, [open]);

  useEscapeLayer({
    open,
    onEscape: () => {
      setOpenInternal(false);
      const returnTo = returnToRef?.current;
      (returnTo?.isConnected ? returnTo : openerRef.current)?.focus({ preventScroll: true });
    },
    within: [ref, surfaceRef],
    closesOnBack: closeOnBack,
  });

  /* Closed any other way, the keyboard goes back only if it would be lost with the surface. */
  const wasOpenRef = useRef(open);
  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = open;
    if (!wasOpen || open) return;
    const active = document.activeElement;
    const lost = active === null || active === document.body || !active.isConnected || active.closest('[inert]') !== null;
    if (lost) openerRef.current?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || isInside(event.target)) return;
      setOpenInternal(false);
    };
    /*
     * A resize closes it: a portalled surface is placed from its trigger's rect measured once at open,
     * and below `lg` the rail hides, which would leave an orphan popover with no trigger.
     */
    const handleResize = () => setOpenInternal(false);
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('resize', handleResize);
    };
  }, [open, isInside]);

  useEffect(() => {
    if (!open || !closeOnFocusAway) return;
    /*
     * A press is judged by where it lands, above, not by where it leaves focus: macOS WebKit focuses a
     * pressed button's nearest focusable ancestor, outside, so closing on that focus would let the
     * trigger's own click toggle the popover open again.
     */
    let pressingInside = false;
    const notePressStart = (event: PointerEvent) => {
      pressingInside = isInside(event.target);
    };
    const notePressEnd = () => {
      pressingInside = false;
    };
    const handleFocusIn = (event: FocusEvent) => {
      if (pressingInside || !(event.target instanceof Node) || isInside(event.target)) return;
      setOpenInternal(false);
    };
    window.addEventListener('pointerdown', notePressStart, true);
    window.addEventListener('pointerup', notePressEnd, true);
    window.addEventListener('pointercancel', notePressEnd, true);
    document.addEventListener('focusin', handleFocusIn);
    return () => {
      window.removeEventListener('pointerdown', notePressStart, true);
      window.removeEventListener('pointerup', notePressEnd, true);
      window.removeEventListener('pointercancel', notePressEnd, true);
      document.removeEventListener('focusin', handleFocusIn);
    };
  }, [open, closeOnFocusAway, isInside]);

  return { open, setOpen, ref, surfaceRef };
}
