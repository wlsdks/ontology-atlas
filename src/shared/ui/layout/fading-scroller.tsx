import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';

const FOCUS = 'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]';

/** What does not fit scrolls, and fades out below as long as more of it stands there. */
export function FadingScroller({ testId, label, className, children }: { testId?: string; /** Its name once it takes the keyboard. */ label?: string; className: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [hasMoreBelow, setHasMoreBelow] = useState(false);
  const [canScroll, setCanScroll] = useState(false);
  useLayoutEffect(() => {
    const [outer, inner] = [box.current, content.current];
    if (!outer || !inner) return undefined;
    const measure = () => {
      setCanScroll(outer.scrollHeight > outer.clientHeight);
      setHasMoreBelow(outer.scrollHeight - outer.scrollTop - outer.clientHeight > 1);
    };
    const sizes = new ResizeObserver(measure);
    sizes.observe(outer);
    sizes.observe(inner);
    outer.addEventListener('scroll', measure, { passive: true });
    return () => {
      sizes.disconnect();
      outer.removeEventListener('scroll', measure);
    };
  }, []);
  return (
    <div ref={box} data-testid={testId} role={canScroll && label ? 'region' : undefined} aria-label={canScroll ? label : undefined} tabIndex={canScroll ? 0 : undefined} className={cn('min-h-0 overflow-y-auto overscroll-contain', hasMoreBelow && '[mask-image:linear-gradient(to_bottom,black_calc(100%-2rem),transparent)]', FOCUS)}>
      <div ref={content} className={className}>{children}</div>
    </div>
  );
}
