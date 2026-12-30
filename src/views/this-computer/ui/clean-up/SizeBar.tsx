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

const LIGHT = 'bg-[color:var(--color-text-primary)]';
export const PART_INK: Record<PartName, string> = { cache: LIGHT, stayingCache: LIGHT, nodeModules: 'bg-(--work-unheld)', rest: 'bg-(--work-unheld-body)' };
const INK: Record<Goes, Record<PartName, string>> = {
  whole: PART_INK,
  cache: { cache: LIGHT, stayingCache: `${LIGHT} opacity-50`, nodeModules: 'bg-(--work-unheld-body)', rest: 'bg-[color:var(--color-overlay-3)]' },
  nothing: { cache: 'bg-(--work-unheld-body)', stayingCache: 'bg-(--work-unheld-body)', nodeModules: 'bg-(--work-part-unheld)', rest: 'bg-[color:var(--color-overlay-3)]' },
};

const LETTER = 7.5;
const BESIDE_WORD = 6;
const fits = (words: string, width: number) => words.length * LETTER + 2 * BESIDE_WORD <= width;

/** All a folder holds, light where it goes; an outline is left of what went. */
export function SizeBar({ row, goes, standing, scale }: { row: CleanUpRow; goes: Goes; standing: RowStanding; scale: number }) {
  const t = useTranslations('thisComputer.cleanUp');
  const isReduced = usePrefersReducedMotion();
  const move = isReduced ? { duration: 0 } : MOTION.slow;
  const { bytes, parts } = row;
  if (bytes === undefined) return <span data-testid="clean-up-unread" className="text-body text-[color:var(--color-text-tertiary)]">{t('measuringSize')}</span>;
  if (bytes === null && parts === null) return <span className="text-body text-[color:var(--color-text-tertiary)]">{t('unknownSize')}</span>;
  const words = (of: number) => (wholeGb(of) > 0 ? t('gb', { size: wholeGb(of) }) : t('small'));
  const drawn = drawnParts(row, scale);
  // The part that carries its own amount, where that has room; any other amount stands after the bar.
  const told = goes === 'cache' || !parts?.stayingCacheBytes ? 'cache' : 'stayingCache';
  const toldBytes = parts?.[told === 'cache' ? 'cacheBytes' : 'stayingCacheBytes'] ?? 0;
  const isInside = goes !== 'whole' && wholeGb(toldBytes) > 0 && fits(words(toldBytes), drawn.find(({ name }) => name === told)?.width ?? 0);
  const beside = goes === 'cache' ? toldBytes : (bytes ?? (parts ? heldOf(parts) : 0));
  const gb = wholeGb(bytes ?? 0);
  const leftShare = standing.isGone ? 0 : gb > 0 ? standing.leftGb / gb : 1;
  const isStaying = standing.tone === 'stays';
  return (
    <span data-testid="clean-up-bar" data-tone={standing.tone} data-left={standing.leftGb} className="flex h-5 items-center gap-0.5 whitespace-nowrap">
      {drawn.map(({ name, width }) => {
        const isGoing = goes === 'whole' || (goes === 'cache' && name === 'cache');
        const isWhole = !isGoing || leftShare === 1;
        return (
          <span key={name} className={cn('relative h-full flex-none rounded-micro', !isWhole && 'shadow-[inset_0_0_0_1px_var(--color-border-strong)]')} style={{ width }}>
            <motion.span initial={false} animate={{ scaleX: isGoing ? leftShare : 1 }} transition={move}
              className={cn('absolute inset-0 origin-left rounded-micro', INK[isStaying ? 'nothing' : goes][name])} />
            {name === told && isInside && isWhole ? (
              <span className={cn('absolute inset-0 flex items-center pl-1.5 text-label leading-label font-[var(--font-weight-emphasis)]', goes === 'cache' && !isStaying ? 'text-[color:var(--color-text-on-accent)]' : 'text-[color:var(--color-text-primary)]')}>{words(toldBytes)}</span>
            ) : null}
          </span>
        );
      })}
      {isInside || standing.isGone ? null : (
        <span className={cn('pl-2', goes !== 'nothing' && !isStaying && wholeGb(beside) > 0 ? 'text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]' : 'text-body text-[color:var(--color-text-tertiary)]')}>{words(beside)}</span>
      )}
    </span>
  );
}
