import { motion } from 'framer-motion';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { MOTION } from '@/shared/motion/tokens';

import type { RowStanding } from '../../model/clean-up-turns';

const LAYER = 'absolute inset-0 flex items-center rounded-chip pl-2.5 text-body-lg font-[var(--font-weight-strong)]';

/** Light goes, grey stays; the outline under it is what went. */
export function SizeBar({ width, height, gb, standing: { tone, leftGb } }: { width: number; height: number; gb: number; standing: RowStanding }) {
  const t = useTranslations('thisComputer.cleanUp');
  const isReduced = usePrefersReducedMotion();
  const move = isReduced ? { duration: 0 } : MOTION.expressive;
  const wentShare = gb > 0 ? 1 - leftGb / gb : 0;
  return (
    <span data-testid="clean-up-bar" data-tone={tone} data-left={leftGb} className="relative block flex-none" style={{ width, height }}>
      <span className={cn(LAYER, 'text-[color:var(--color-text-secondary)] shadow-[inset_0_0_0_1px_var(--color-border-strong)]')}>
        <span aria-hidden>{gb}</span><span className="sr-only">{t('gb', { size: gb })}</span>
      </span>
      <motion.span aria-hidden initial={false} animate={{ clipPath: `inset(0% ${wentShare * 100}% 0% 0%)` }} transition={move}
        className={cn(LAYER, tone === 'goes' ? 'bg-[color:var(--color-text-secondary)] text-[color:var(--frame-canvas)]' : 'bg-[color:var(--work-part-unheld)] text-[color:var(--color-text-primary)]')}>
        {gb}
      </motion.span>
    </span>
  );
}
