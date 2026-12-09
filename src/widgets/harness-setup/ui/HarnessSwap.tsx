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

/**
 * A pane whose subject changes: the new frame fades in while the old one, inert and laid over it
 * without taking space, fades out for one exit window. Under reduced motion the new frame simply
 * replaces the old.
 */
export function HarnessSwap({ token, render }: { token: string | null; render: (token: string, current: boolean) => ReactNode }) {
  const { leaving } = useSurfaceSwap(token);
  const still = usePrefersReducedMotion();
  const leavingRef = useRef<HTMLDivElement | null>(null);
  /* Every commit: a re-render of the leaving frame may set an attribute again. */
  useLayoutEffect(() => {
    if (leavingRef.current) stripIdentity(leavingRef.current);
  });
  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      {token !== null ? (
        <div key={token} className="motion-swap-in flex min-h-0 min-w-0 flex-1 flex-col motion-reduce:animate-none">
          {render(token, true)}
        </div>
      ) : null}
      {leaving !== null && !still ? (
        <div ref={leavingRef} inert aria-hidden className="motion-swap-out pointer-events-none absolute inset-x-0 top-0 min-w-0 [&_.motion-stagger-in]:animate-none">
          {render(leaving, false)}
        </div>
      ) : null}
    </div>
  );
}
