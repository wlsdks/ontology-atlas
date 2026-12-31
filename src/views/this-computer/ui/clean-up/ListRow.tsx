import type { LiHTMLAttributes, ReactNode } from 'react';
import { motion } from 'framer-motion';

import { cn } from '@/shared/lib/cn';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { MOTION } from '@/shared/motion/tokens';
import { RunPulse } from '@/shared/motion/status-glyphs/RunPulse';

import { rowClass } from '../frame/Box';

interface ListRowProps extends Pick<LiHTMLAttributes<HTMLLIElement>, 'title'> {
  id: string;
  sign: ReactNode;
  isAtWork?: boolean;
  name: ReactNode;
  /** It can go, so its name stands out. */
  isStrong: boolean;
  fact: ReactNode;
  children?: ReactNode;
  /** `data-` attributes of the row. */
  marks: Record<`data-${string}`, string | true | undefined>;
  /** Changes where a row moves to another box, which alone slides it. */
  place: string;
}

/** One row on the shared columns: its fact takes those of the cores and the memory, which this view has no use for. */
export function ListRow({ id, sign, isAtWork = false, name, isStrong, fact, children, marks, place, title }: ListRowProps) {
  const isReduced = usePrefersReducedMotion();
  return (
    <motion.li layoutId={`clean-up:${id}`} layout={isReduced ? false : 'position'} layoutDependency={place} transition={MOTION.settle} tabIndex={-1} {...marks}
      className={cn(rowClass(), 'computer-columns outline-hidden')}>
      <span aria-hidden className="flex h-[1lh] items-center text-body-lg leading-body-lg text-[color:var(--color-text-tertiary)] [grid-area:sign] @max-[860px]/list:self-start">{isAtWork ? <RunPulse /> : sign}</span>
      <span title={title} className={cn('flex min-w-0 pr-1.5 text-body-lg leading-body-lg [grid-area:name] @max-[860px]/list:[grid-area:name/name/name/memory] @max-[660px]/list:[grid-area:name]', isStrong ? 'font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}>{name}</span>
      <span className="flex min-w-0 pr-3 [grid-area:fact/fact/fact/memory] @max-[660px]/list:[grid-area:fact]">{fact}</span>
      <span className="flex min-w-0 items-center [grid-area:lane] @max-[660px]/list:[grid-column:cores/lane]">{children}</span>
    </motion.li>
  );
}
