import { motion } from 'framer-motion';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { MOTION } from '@/shared/motion/tokens';

import { wholeGb, type CleanUpRow } from '../../model/clean-up-rows';
import { drawnParts, heldOf, type PartName } from '../../model/clean-up-sizes';
import type { RowStanding } from '../../model/clean-up-turns';

/** What goes of a row: all of it, its build cache, or nothing. */
export type Goes = 'whole' | 'cache' | 'nothing';

/** What each ink of a bar is, whatever row it stands in: white goes, stripes are build cache that stays. */
export const PART_INK: Record<PartName, string> = {
  cache: 'bg-[color:var(--color-text-primary)]',
  stayingCache: 'bg-[repeating-linear-gradient(135deg,var(--color-text-primary)_0_2px,transparent_2px_5px)]',
  nodeModules: 'bg-(--work-unheld)',
  rest: 'bg-(--work-unheld-body)',
};

const LETTER = 7.5;
const BESIDE_WORD = 6;
const fits = (words: string, width: number) => words.length * LETTER + 2 * BESIDE_WORD <= width;

/** All a folder holds, white where it goes; an outline is left of what went. */
export function SizeBar({ row, goes, standing, scale }: { row: CleanUpRow; goes: Goes; standing: RowStanding; scale: number }) {
  const t = useTranslations('thisComputer.cleanUp');
  const isReduced = usePrefersReducedMotion();
  const move = isReduced ? { duration: 0 } : MOTION.slow;
  const { bytes, parts } = row;
  if (bytes === undefined) return <span data-testid="clean-up-unread" className="text-body text-[color:var(--color-text-tertiary)]">{t('measuringSize')}</span>;
  if (bytes === null && parts === null) return <span className="text-body text-[color:var(--color-text-tertiary)]">{t('unknownSize')}</span>;
  const words = (of: number) => (wholeGb(of) > 0 ? t('gb', { size: wholeGb(of) }) : t('small'));
  const isStaying = goes === 'nothing' || standing.tone === 'stays';
  const isWhole = goes === 'whole' && !isStaying;
  const drawn = drawnParts(row, scale, isWhole);
  const held = bytes ?? (parts ? heldOf(parts) : 0);
  const goesBytes = goes === 'cache' ? (parts?.cacheBytes ?? 0) : held;
  const isInside = !isStaying && wholeGb(goesBytes) > 0 && fits(words(goesBytes), drawn.find(({ name }) => name === 'cache')?.width ?? 0);
  const gb = wholeGb(bytes ?? 0);
  const leftShare = standing.isGone ? 0 : gb > 0 ? standing.leftGb / gb : 1;
  return (
    <span data-testid="clean-up-bar" data-tone={standing.tone} data-left={standing.leftGb} className="flex h-5 items-center gap-0.5 whitespace-nowrap">
      {drawn.map(({ name, width }) => {
        const isGoing = name === 'cache' && (!isStaying || standing.wentGb > 0);
        const isFull = !isGoing || leftShare === 1;
        return (
          <span key={name} className={cn('relative h-full flex-none rounded-micro', !isFull && 'shadow-[inset_0_0_0_1px_var(--color-border-strong)]')} style={{ width }}>
            <motion.span initial={false} animate={{ scaleX: isGoing ? leftShare : 1 }} transition={move}
              className={cn('absolute inset-0 origin-left rounded-micro', PART_INK[isStaying && name === 'cache' ? 'stayingCache' : name], isStaying && 'opacity-60')} />
            {name === 'cache' && isInside && isFull ? (
              <span className="absolute inset-0 flex items-center pl-1.5 text-label leading-label font-[var(--font-weight-emphasis)] text-[color:var(--color-text-on-accent)]">{words(goesBytes)}</span>
            ) : null}
          </span>
        );
      })}
      {isInside || standing.isGone ? null : (
        <span className={cn('pl-2', !isStaying && wholeGb(goesBytes) > 0 ? 'text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]' : 'text-body text-[color:var(--color-text-tertiary)]')}>{words(goesBytes)}</span>
      )}
    </span>
  );
}
