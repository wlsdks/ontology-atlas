import { useEffect, useState } from 'react';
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

/** What each ink of a bar is, whatever row it stands in: white goes, quiet stripes are build cache that stays. */
export const PART_INK: Record<PartName, string> = {
  cache: 'bg-[color:var(--color-text-primary)]',
  stayingCache: 'bg-(--work-unheld-body) bg-[repeating-linear-gradient(135deg,color-mix(in_srgb,var(--work-unheld-body),var(--work-unheld))_0_1.5px,transparent_1.5px_8px)]',
  nodeModules: 'bg-(--work-unheld)',
  rest: 'bg-(--work-unheld-body)',
};

const LETTER = 7.5;
const BESIDE_WORD = 6;
const fits = (words: string, width: number) => words.length * LETTER + 2 * BESIDE_WORD <= width;

/** By its folder, how long each bar was drawn last: a row that moves to another box goes on from there, and no visit grows it anew. */
const drawnWidths = new Map<string, number>();
const GAP = 2;
/** While a row is counted a shorter bar would read as a stray line, and none as a folder nobody looks at. */
const LEAST_COUNTED = 8;
/** Each answer finds the bar still on its way to the one before, so it grows on at one pace. */
const COUNTING = { duration: MOTION.slow.duration, ease: 'linear' } as const;

/** All a folder holds, white where it goes; an outline is left of what went. It grows to its length: evenly while `isCounting`, and says its amount once it stands. */
export function SizeBar({ row, goes, standing, scale, isWaiting = false, isCounting = false }: { row: CleanUpRow; goes: Goes; standing: RowStanding; scale: number; isWaiting?: boolean; isCounting?: boolean }) {
  const t = useTranslations('thisComputer.cleanUp');
  const isReduced = usePrefersReducedMotion();
  const move = isReduced ? { duration: 0 } : isCounting ? COUNTING : MOTION.slow;
  const { bytes, parts } = row;
  const isWhole = goes === 'whole' && standing.tone !== 'stays';
  const drawn = drawnParts(row, scale, isWhole);
  const fullWidth = drawn.reduce((sum, { width }) => sum + width, 0) + GAP * Math.max(0, drawn.length - 1);
  const barWidth = isCounting && fullWidth > 0 ? Math.max(LEAST_COUNTED, fullWidth) : fullWidth;
  const [widthBefore] = useState(() => (isCounting ? undefined : drawnWidths.get(row.path)));
  useEffect(() => { if (parts !== null) drawnWidths.set(row.path, barWidth); }, [row.path, parts, barWidth]);
  if (isWaiting && bytes === undefined && parts === null) return null;
  if (isCounting && barWidth === 0) return null;
  if (bytes === undefined && parts === null) return <span data-testid="clean-up-unread" className="text-body text-[color:var(--color-text-tertiary)]">{t('measuringSize')}</span>;
  if (bytes === null && parts === null) return <span className="text-body text-[color:var(--color-text-tertiary)]">{t('unknownSize')}</span>;
  const words = (of: number) => (wholeGb(of) > 0 ? t('gb', { size: wholeGb(of) }) : t('small'));
  const isStaying = goes === 'nothing' || standing.tone === 'stays';
  const held = bytes ?? (parts ? heldOf(parts) : 0);
  const goesBytes = goes === 'cache' ? (parts?.cacheBytes ?? 0) : held;
  // The piece that carries its own amount, where that has room; any other amount stands after the bar.
  const told: PartName = goes === 'nothing' ? 'stayingCache' : 'cache';
  const toldBytes = goes === 'nothing' ? (parts?.stayingCacheBytes ?? 0) : isStaying ? 0 : goesBytes;
  const isInside = wholeGb(toldBytes) > 0 && fits(words(toldBytes), drawn.find(({ name }) => name === told)?.width ?? 0);
  const gb = wholeGb(bytes ?? 0);
  const leftShare = standing.isGone ? 0 : gb > 0 ? standing.leftGb / gb : 1;
  return (
    <span data-testid="clean-up-bar" data-tone={standing.tone} data-left={standing.leftGb} className="flex h-5 items-center whitespace-nowrap">
      <motion.span initial={{ width: widthBefore ?? 0 }} animate={{ width: barWidth }} transition={move} className="flex h-full flex-none gap-0.5">
        {drawn.map(({ name, width }) => {
          const isGoing = name === 'cache' && (!isStaying || standing.wentGb > 0);
          const isFull = !isGoing || leftShare === 1;
          return (
            <span key={name} className={cn('relative h-full min-w-0.5 rounded-micro', !isFull && 'shadow-[inset_0_0_0_1px_var(--color-border-strong)]')} style={{ flex: `${width} 1 0px` }}>
              <motion.span initial={false} animate={{ scaleX: isGoing ? leftShare : 1 }} transition={move}
                className={cn('absolute inset-0 origin-left rounded-micro', PART_INK[isStaying && name === 'cache' ? 'stayingCache' : name], isStaying && 'opacity-60')} />
              {name === told && isInside && isFull ? (
                <span className={cn('absolute inset-0 flex items-center pl-1.5 text-label leading-label font-[var(--font-weight-emphasis)]', isStaying ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-on-accent)]')}>{words(toldBytes)}</span>
              ) : null}
            </span>
          );
        })}
      </motion.span>
      {isCounting || bytes === undefined || isInside || standing.isGone ? null : (
        <motion.span initial={{ opacity: widthBefore === undefined ? 0 : 1 }} animate={{ opacity: 1 }} transition={{ ...MOTION.base, delay: isReduced ? 0 : MOTION.slow.duration }} className={cn('pl-2', !isStaying && wholeGb(goesBytes) > 0 ? 'text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]' : 'text-body text-[color:var(--color-text-tertiary)]')}>{words(goesBytes)}</motion.span>
      )}
    </span>
  );
}
