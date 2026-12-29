import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { diskFiguresOf, type OfferedDisk } from '@/widgets/work-monitor';

import { wholeGb } from '../../model/clean-up-rows';
import { PRESS, SLIDE } from './Columns';

/** Under this width what can go stands on a line of its own. */
const NARROW = 400;

/** The disk as one small picture; the whole of it leads to the view that clears it. */
export function DiskDoor({ disk, at, onOpen }: { disk: OfferedDisk; at: { left: number; top: number; width: number; height: number }; onOpen: () => void }) {
  const t = useTranslations('workStatus.resources');
  const own = useTranslations('thisComputer');
  const { freeGb, totalGb, usedShare } = diskFiguresOf(disk);
  const canGo = wholeGb(disk.figure?.wholeProfileBytes ?? 0);
  const goes = totalGb === 0 ? 0 : Math.min(usedShare, canGo / totalGb);
  const isNarrow = at.width < NARROW;
  const clears = canGo === 0 ? null : (
    <span className="relative flex flex-none items-center gap-2"><i aria-hidden className="h-4 w-2.5 rounded-micro bg-[color:var(--color-text-primary)]" />{own('canClear', { size: canGo })}</span>
  );
  return (
    <button type="button" data-testid="computer-disk-door" onClick={onOpen} style={at}
      className={cn('group/door absolute flex flex-col justify-between gap-2 rounded-card bg-[color:var(--color-elevated)] px-5 pb-5 pt-3.5 text-left', SLIDE, PRESS)}>
      <span aria-hidden className="absolute inset-0 rounded-card transition-colors duration-[var(--motion-fast)] group-hover/door:bg-[color:var(--color-overlay-1)] group-active/door:bg-[color:var(--color-overlay-2)]" />
      <span className="relative flex h-7 w-full items-center justify-between gap-3">
        <span className="truncate text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t('disk')} {t('left', { left: `${freeGb} ${t('gb')}` })}</span>
        {isNarrow ? null : clears}
      </span>
      {isNarrow ? clears : null}
      <span aria-hidden className="relative flex min-h-4 w-full flex-1 overflow-hidden rounded-chip bg-[color:var(--color-frame)]">
        <span className="h-full bg-[color:var(--work-unheld-body)]" style={{ width: `${(usedShare - goes) * 100}%` }} />
        <span className="h-full bg-[color:var(--color-text-primary)]" style={{ width: `${goes * 100}%` }} />
      </span>
    </button>
  );
}
