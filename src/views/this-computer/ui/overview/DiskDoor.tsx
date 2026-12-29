import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { diskFiguresOf, nextStep, type OfferedDisk } from '@/widgets/work-monitor';

import { PRESS, SLIDE } from './Columns';

const NARROW = 360;

/** The disk as one small picture; the whole of it leads to what can be cleared. */
export function DiskDoor({ disk, at, onOpen }: { disk: OfferedDisk; at: { left: number; top: number; width: number; height: number }; onOpen: () => void }) {
  const t = useTranslations('workStatus.resources');
  const own = useTranslations('thisComputer');
  const { freeGb, totalGb, usedShare } = diskFiguresOf(disk);
  const canGo = nextStep(disk)?.sizeGb ?? 0;
  const goes = totalGb === 0 ? 0 : Math.min(usedShare, canGo / totalGb);
  return (
    <button type="button" data-testid="computer-disk-door" onClick={onOpen} style={at}
      className={cn('group/door absolute flex flex-col justify-between rounded-card bg-[color:var(--color-elevated)] px-5 pb-5 pt-3.5 text-left', SLIDE, PRESS)}>
      <span aria-hidden className="absolute inset-0 rounded-card transition-colors duration-[var(--motion-fast)] group-hover/door:bg-[color:var(--color-overlay-1)] group-active/door:bg-[color:var(--color-overlay-2)]" />
      <span className="relative flex h-7 w-full items-center justify-between gap-3">
        <span className="truncate text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t('disk')} {t('left', { left: `${freeGb} ${t('gb')}` })}</span>
        {canGo > 0 && at.width >= NARROW ? <span className="flex-none">{own('canClear', { size: canGo })}</span> : null}
      </span>
      <span aria-hidden className="relative flex h-11 w-full overflow-hidden rounded-chip bg-[color:var(--color-frame)]">
        <span className="h-full bg-[color:var(--work-unheld-body)]" style={{ width: `${(usedShare - goes) * 100}%` }} />
        <span className="h-full bg-[color:var(--color-text-primary)]" style={{ width: `${goes * 100}%` }} />
      </span>
    </button>
  );
}
