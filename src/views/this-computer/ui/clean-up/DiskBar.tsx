import { motion } from 'framer-motion';
import { useTranslations } from 'use-intl';

import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { MOTION } from '@/shared/motion/tokens';

export interface DiskPart {
  id: string;
  /** What it was to give. */
  wholeGb: number;
  leftGb: number;
}

function Label({ word, gb }: { word: string; gb: number }) {
  return (
    <span className="flex items-baseline gap-2 whitespace-nowrap text-[color:var(--color-text-primary)]">
      {word}<span className="text-body-lg font-[var(--font-weight-strong)]">{gb}</span>
    </span>
  );
}

/** The whole disk in one line: what stays, what goes a worktree at a time, and what is free. */
export function DiskBar({ height, totalGb, staysGb, freeGb, parts }: { height: number; totalGb: number; staysGb: number; freeGb: number; parts: readonly DiskPart[] }) {
  const t = useTranslations('thisComputer');
  const isReduced = usePrefersReducedMotion();
  const move = isReduced ? { duration: 0 } : MOTION.expressive;
  const share = (gb: number) => `${(totalGb > 0 ? gb / totalGb : 0) * 100}%`;
  const goes = parts.filter(({ wholeGb }) => wholeGb > 0).sort((a, b) => a.wholeGb - b.wholeGb);
  return (
    <div aria-hidden data-testid="clean-up-disk" className="mt-2 flex overflow-hidden rounded-chip bg-[color:var(--color-overlay-2)]" style={{ height }}>
      <span className="flex min-w-0 flex-none items-center overflow-hidden rounded-chip bg-[color:var(--work-part-unheld)] pl-3" style={{ width: share(staysGb) }}>
        <Label word={t(goes.length > 0 ? 'cleanUp.stays' : 'cleanUp.used')} gb={staysGb} />
      </span>
      {goes.map(({ id, leftGb }) => (
        <motion.span key={id} initial={false} animate={{ width: share(leftGb), minWidth: leftGb > 0 ? 2 : 0, marginLeft: leftGb > 0 ? 2 : 0 }}
          transition={move} className="flex-none rounded-micro bg-[color:var(--color-text-secondary)]" />
      ))}
      <span className="flex min-w-0 flex-1 items-center overflow-hidden pl-3.5"><Label word={t('bar.left')} gb={freeGb} /></span>
    </div>
  );
}
