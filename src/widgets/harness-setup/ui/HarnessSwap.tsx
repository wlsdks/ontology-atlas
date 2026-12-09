import { useLayoutEffect, useRef, type ReactNode } from 'react';

import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { useSurfaceSwap } from '@/shared/lib/render-timing/use-presence';

const IDENTITY = /^(?:id|role|tabindex|data-.*|aria-.*)$/;

/**
 * Strips what identifies the nodes of a frame that only fades out (ids, roles, test ids, states),
 * so no query, label or keyboard pane finds the old subject twice.
 */
function stripIdentity(frame: HTMLElement) {
  for (const element of frame.querySelectorAll<HTMLElement>('*')) {
    for (const name of element.getAttributeNames()) {
      if (IDENTITY.test(name)) element.removeAttribute(name);
    }
  }
}

type Scrolled = { token: string; offsets: Map<number, number> };

/** Where each scrolled box of a frame stands, by its place in the frame's tree. */
function scrollOffsets(frame: HTMLElement): Map<number, number> {
  const offsets = new Map<number, number>();
  frame.querySelectorAll<HTMLElement>('*').forEach((element, index) => {
    if (element.scrollTop > 0) offsets.set(index, element.scrollTop);
  });
  return offsets;
}

/**
 * A pane whose subject changes: the new frame fades in while the old one, inert and laid over it
 * without taking space, fades out for one exit window. The old frame is drawn again for that window,
 * in the same bounded box and put back where it was scrolled: a code view must not jump to its top
 * as it leaves. Under reduced motion the new frame simply replaces the old.
 */
export function HarnessSwap({ token, render }: { token: string | null; render: (token: string, current: boolean) => ReactNode }) {
  const { leaving } = useSurfaceSwap(token);
  const still = usePrefersReducedMotion();
  const leavingRef = useRef<HTMLDivElement | null>(null);
  const scrolled = useRef<Scrolled | null>(null);
  const restored = useRef<string | null>(null);
  /* Every commit: a re-render of the leaving frame may set an attribute again. */
  useLayoutEffect(() => {
    const frame = leavingRef.current;
    if (!frame) {
      restored.current = null;
      return;
    }
    stripIdentity(frame);
    if (leaving === null || restored.current === leaving) return;
    restored.current = leaving;
    if (scrolled.current?.token !== leaving) return;
    const offsets = scrolled.current.offsets;
    frame.querySelectorAll<HTMLElement>('*').forEach((element, index) => {
      const top = offsets.get(index);
      if (top !== undefined) element.scrollTop = top;
    });
  });
  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      {token !== null ? (
        <div
          key={token}
          className="motion-swap-in flex min-h-0 min-w-0 flex-1 flex-col motion-reduce:animate-none"
          onScrollCapture={(event) => {
            scrolled.current = { token, offsets: scrollOffsets(event.currentTarget) };
          }}
        >
          {render(token, true)}
        </div>
      ) : null}
      {leaving !== null && !still ? (
        <div ref={leavingRef} inert aria-hidden className="motion-swap-out pointer-events-none absolute inset-0 flex min-h-0 min-w-0 flex-col [&_.motion-stagger-in]:animate-none">
          {render(leaving, false)}
        </div>
      ) : null}
    </div>
  );
}
