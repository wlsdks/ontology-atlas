import { useLayoutEffect, useRef, useState, type ReactNode, type UIEventHandler } from 'react';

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
 * The incoming frame. One that arrives while another leaves waits out the leaving one's fade
 * (`--motion-fast`) before its own starts, so two subjects are never legible at once. Decided once,
 * when the frame mounts: changing an animation's delay while it runs would jump its opacity.
 */
function IncomingFrame({
  swapped,
  onScroll,
  onAppear,
  children,
}: {
  swapped: boolean;
  onScroll: UIEventHandler<HTMLDivElement>;
  /** Its fade has begun: from here it is legible, and a later swap fades it out. */
  onAppear: () => void;
  children: ReactNode;
}) {
  const [after] = useState(swapped);
  return (
    <div
      data-swap-after={after || undefined}
      className={`motion-swap-in flex min-h-0 min-w-0 flex-1 flex-col motion-reduce:animate-none${after ? ' [animation-delay:var(--motion-fast)]' : ''}`}
      onScrollCapture={onScroll}
      onAnimationStart={(event) => {
        if (event.target === event.currentTarget) onAppear();
      }}
    >
      {children}
    </div>
  );
}

/**
 * A pane whose subject changes: the old frame, inert and laid over the new one without taking space,
 * fades out over `--motion-fast`, and only then does the new one fade in, so the two never read
 * through each other. The old frame is drawn again for that window, in the same bounded box and put
 * back where it was scrolled: a code view must not jump to its top as it leaves. Under reduced
 * motion the new frame simply replaces the old.
 */
export function HarnessSwap({ token, render }: { token: string | null; render: (token: string, current: boolean) => ReactNode }) {
  const { leaving } = useSurfaceSwap(token);
  const still = usePrefersReducedMotion();
  /*
   * The frame drawn leaving is the last one that appeared. A subject passed over before its fade
   * began (arrow keys held down) was never legible, so it never flashes back to fade out; the
   * frame already leaving keeps leaving instead.
   */
  const [appeared, setAppeared] = useState<string | null>(token);
  const [swap, setSwap] = useState<{ token: string | null; frame: string | null }>({ token, frame: null });
  let frame = swap.frame;
  if (swap.token !== token) {
    frame = swap.token !== null && swap.token === appeared ? swap.token : swap.frame;
    setSwap({ token, frame });
  } else if (leaving === null && frame !== null) {
    frame = null;
    setSwap({ token, frame });
  }
  const fading = leaving !== null ? frame : null;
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
    if (fading === null || restored.current === fading) return;
    restored.current = fading;
    if (scrolled.current?.token !== fading) return;
    const offsets = scrolled.current.offsets;
    frame.querySelectorAll<HTMLElement>('*').forEach((element, index) => {
      const top = offsets.get(index);
      if (top !== undefined) element.scrollTop = top;
    });
  });
  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      {token !== null ? (
        <IncomingFrame
          key={token}
          swapped={leaving !== null && !still}
          onScroll={(event) => {
            scrolled.current = { token, offsets: scrollOffsets(event.currentTarget) };
          }}
          onAppear={() => setAppeared(token)}
        >
          {render(token, true)}
        </IncomingFrame>
      ) : null}
      {fading !== null && !still ? (
        <div
          key={fading}
          ref={leavingRef}
          inert
          aria-hidden
          className="motion-swap-out pointer-events-none absolute inset-0 flex min-h-0 min-w-0 flex-col [&_.motion-stagger-in]:animate-none"
        >
          {render(fading, false)}
        </div>
      ) : null}
    </div>
  );
}
