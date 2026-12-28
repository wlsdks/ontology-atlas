import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

import { FOCUS_CLASS } from './work-classes';

/** What is left on a disk that runs short, in the title bar while the list is folded. */
export function DiskShortLine({ freeGb, onOpen }: { freeGb: number; onOpen: () => void }) {
  const t = useTranslations('workStatus');
  return (
    <button type="button" data-testid="work-disk" title={t('bar.open')} onClick={onOpen} className={cn('flex h-7 flex-none items-center whitespace-nowrap rounded-chip px-2.25 text-body leading-body tabular-nums text-[color:var(--color-status-warning)] transition-colors hover:bg-[color:var(--color-overlay-2)]', FOCUS_CLASS)}>
      <span>{t.rich('disk.low', { free: freeGb, figure: (chunks) => <span className="font-[var(--font-weight-emphasis)]">{chunks}</span> })}</span>
    </button>
  );
}
