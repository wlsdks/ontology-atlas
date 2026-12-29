import { useLayoutEffect, useRef } from 'react';

import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { cn } from '@/shared/lib/cn';
import { MOTION, MOTION_EASE } from '@/shared/motion';

import { CommandWords } from './CommandWords';

const TIMING: KeyframeAnimationOptions = { duration: MOTION.base.duration * 1000, easing: `cubic-bezier(${MOTION_EASE.join(', ')})` };

/** A command cut at its end while its row is closed, and wrapped in full, at the row's own pace, once it opens. */
export function OpeningText({ text, open, className }: { text: string; open: boolean; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const heightRef = useRef<number | null>(null);
  const reduced = usePrefersReducedMotion();
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const from = heightRef.current;
    const to = node.getBoundingClientRect().height;
    heightRef.current = to;
    if (reduced || from === null || from === to || typeof node.animate !== 'function') return;
    node.animate([{ height: `${from}px` }, { height: `${to}px` }], TIMING);
  }, [open, reduced]);
  return (
    <span ref={ref} title={open ? undefined : text} className={cn('block min-w-0 overflow-hidden', open ? 'whitespace-normal' : 'truncate', className)}>
      {open ? <CommandWords text={text} /> : text}
    </span>
  );
}
