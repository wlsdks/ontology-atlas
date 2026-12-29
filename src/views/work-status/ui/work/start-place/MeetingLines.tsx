import { motion } from 'framer-motion';

import { cn } from '@/shared/lib/cn';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { MOTION } from '@/shared/motion';

/** The lines end at the ring, so many hundredths of the picture from its left. */
export const RING_AT = '60.5%';
export const RING_RADIUS = 17;

const WIDTH = 100;
const BENDS_AT = 55;
/** The round ends of the lines stand past the box. */
const SHUT = 'inset(-4px 100% -4px -4px)';
const OPEN = 'inset(-4px 0% -4px -4px)';

export const MET = { height: 172, other: 42, place: 86, own: 128 } as const;
export const ALONE = { height: 72, place: 30 } as const;

const bend = (from: number, to: number) => `M0 ${from}H${BENDS_AT}C${(BENDS_AT + WIDTH) / 2} ${from} ${(BENDS_AT + WIDTH) / 2} ${to} ${WIDTH} ${to}`;

const LINE = 'fill-none stroke-current [stroke-linecap:round] [vector-effect:non-scaling-stroke] forced-colors:stroke-[CanvasText]';

/** The way of the new task to its place, and of the one that is there already in its `ink`. Drawn once, from the left. */
export function MeetingLines({ ink }: { ink: string | null }) {
  const isStill = usePrefersReducedMotion();
  const { height, place } = ink === null ? ALONE : MET;
  return (
    <>
      <motion.svg
        key={ink === null ? 'alone' : 'met'}
        aria-hidden
        data-testid="start-place-lines"
        viewBox={`0 0 ${WIDTH} ${height}`}
        preserveAspectRatio="none"
        className="absolute left-0 top-0 overflow-visible"
        style={{ width: RING_AT, height }}
        initial={isStill ? false : { clipPath: SHUT }}
        animate={{ clipPath: OPEN }}
        transition={MOTION.slow}
      >
        <path data-line="new" d={ink === null ? `M0 ${place}H${WIDTH}` : bend(MET.own, place)} strokeWidth={2.5} strokeDasharray="2 6" className={cn(LINE, 'text-[color:var(--color-text-primary)]')} />
        {ink === null ? null : <path data-line="other" d={bend(MET.other, place)} strokeWidth={5} className={cn(LINE, ink)} />}
      </motion.svg>
      <svg aria-hidden width={RING_RADIUS * 2} height={RING_RADIUS * 2} viewBox="-17 -17 34 34" className="absolute -translate-y-1/2" style={{ left: RING_AT, top: place }}>
        <circle r={15.75} fill="none" stroke="currentColor" strokeWidth={2.5} className="text-[color:var(--color-text-primary)] forced-colors:stroke-[CanvasText]" />
        {ink === null ? null : <circle r={7} fill="currentColor" className={cn(ink, 'forced-colors:fill-[CanvasText]')} />}
      </svg>
    </>
  );
}
