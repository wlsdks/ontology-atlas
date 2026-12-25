import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

import { FOCUS_CLASS, FOOT_CLASS } from './work-classes';

const PLACE_CLASS = {
  foot: FOOT_CLASS,
  bar: `flex h-7 flex-none items-center whitespace-nowrap rounded-chip px-2.25 text-body leading-body tabular-nums transition-colors hover:bg-[color:var(--color-overlay-2)] ${FOCUS_CLASS}`,
} as const;

/** What is left on a disk that runs short: a line at the list's foot, or a mark in the title bar while the list is folded. */
export function DiskShortLine({ freeGb, at, onOpen }: { freeGb: number; at: keyof typeof PLACE_CLASS; onOpen: () => void }) {
  const t = useTranslations('workStatus');
  return (
    <button type="button" data-testid="work-disk" title={t('bar.open')} onClick={onOpen} className={cn(PLACE_CLASS[at], 'text-[color:var(--color-status-warning)]')}>
      <span>{t.rich('disk.low', { free: freeGb, figure: (chunks) => <span className="font-[var(--font-weight-emphasis)]">{chunks}</span> })}</span>
    </button>
  );
}
