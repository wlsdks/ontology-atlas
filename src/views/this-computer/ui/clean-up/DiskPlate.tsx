import { motion } from 'framer-motion';
import { useLocale, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { MOTION } from '@/shared/motion/tokens';

import { LABEL, Plate, QUIET } from '../frame/Box';

const HEIGHT = 92;
const SIDE = 16;
/** What a word with its figure needs inside a part. */
const WORD = 130;
const GOES_WORD = 165;
const FREE_WORD = 108;
const LEAST_PART = 2;
const GAP = 2;

function Figure({ word, gb, className, left, right }: { word: string; gb: number; className?: string; left?: number; right?: number }) {
  const t = useTranslations('thisComputer.cleanUp');
  return (
    <span className={cn('absolute inset-y-0 flex items-center gap-1.5 whitespace-nowrap text-body-lg text-[color:var(--color-text-primary)]', className)} style={{ left, right }}>
      {word}<span className="font-[var(--font-weight-emphasis)]">{t('gb', { size: gb })}</span>
    </span>
  );
}

export interface DiskShares {
  totalGb: number;
  freeGb: number;
  /** What no press takes. */
  usedGb: number;
  /** What the press takes, and what of it is left to go. */
  goesGb: number;
  goesLeftGb: number;
}

export interface LastClear {
  atMs: number;
  sizeGb: number;
}

/** The disk in one line: used, what can go, and free. `shares` is `null` where it is not told. */
export function DiskPlate({ shares, last, width }: { shares: DiskShares | null; last: LastClear | null; width: number }) {
  const t = useTranslations('thisComputer.cleanUp');
  const bar = useTranslations('thisComputer.bar');
  const locale = useLocale();
  const isReduced = usePrefersReducedMotion();
  const move = isReduced ? { duration: 0 } : MOTION.expressive;
  const barWidth = Math.max(0, width - 2 * SIDE);
  const pixels = (gb: number) => (shares && shares.totalGb > 0 ? (gb / shares.totalGb) * barWidth : 0);
  const used = shares ? pixels(shares.usedGb) : 0;
  const goes = shares && shares.goesGb > 0 ? Math.max(LEAST_PART, pixels(shares.goesGb)) : 0;
  // What went is cut off its end, so the words need room in what is left of it.
  const goesLeft = shares && shares.goesGb > 0 ? goes * (shares.goesLeftGb / shares.goesGb) : 0;
  const isInside = goesLeft >= GOES_WORD;
  const freeWidth = barWidth - used - goesLeft - GAP;
  const hasFreeWord = freeWidth >= FREE_WORD;
  const hasGoesWord = shares !== null && shares.goesLeftGb > 0 && (isInside || freeWidth >= WORD + FREE_WORD);
  return (
    <Plate tone="sunk" height={HEIGHT} testId="clean-up-disk">
      <div className="flex h-8.5 items-center justify-between px-4">
        <p className="flex items-baseline gap-1.75"><span className={LABEL}>{t('disk')}</span>{shares ? <span className={QUIET}>{t('gb', { size: shares.totalGb })}</span> : null}</p>
        {shares === null ? <span className={QUIET}>{t('freeUnread')}</span> : last ? <span className={QUIET}>{t('last', { date: new Intl.DateTimeFormat(locale, { month: 'long', day: 'numeric' }).format(last.atMs), size: last.sizeGb })}</span> : null}
      </div>
      <div className="absolute inset-x-4 top-8.5 h-11 overflow-hidden rounded-chip bg-[color:var(--color-canvas)]">
        {shares ? (
          <>
            <span className="absolute inset-y-0 left-0 rounded-micro bg-(--work-unheld-body)" style={{ width: used }}>{used >= WORD ? <Figure word={t('inUseDisk')} gb={shares.usedGb} left={14} /> : null}</span>
            {goes > 0 ? (
              <motion.span data-testid="clean-up-disk-goes" initial={false} animate={{ clipPath: `inset(0% ${(1 - shares.goesLeftGb / shares.goesGb) * 100}% 0% 0%)` }} transition={move}
                className="absolute inset-y-0 rounded-micro bg-[color:var(--color-text-primary)]" style={{ left: used + GAP, width: goes }}>
                {isInside ? <Figure word={t('canGo')} gb={shares.goesLeftGb} left={12} className="text-[color:var(--color-text-on-accent)]" /> : null}
              </motion.span>
            ) : null}
            {hasGoesWord && !isInside ? <Figure word={t('canGo')} gb={shares.goesLeftGb} left={used + GAP + goesLeft + 14} /> : null}
            {hasFreeWord ? <Figure word={bar('left')} gb={shares.freeGb} right={14} /> : null}
          </>
        ) : null}
      </div>
    </Plate>
  );
}
