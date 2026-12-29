import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';
import { ClearableMark, diskFiguresOf, diskNow, FREE_INK, type DiskRun } from '@/widgets/work-monitor';

import { wholeGb } from '../../model/clean-up-rows';
import { BarLine } from './LoadBar';

const SLIDE = 'h-full transition-[width] duration-[var(--motion-settle)] ease-[var(--motion-ease)] motion-reduce:transition-none';

/** The build cache that can go, counted as Clean up counts it; `null` until it is measured. */
const cacheGbOf = (run: DiskRun): number | null => {
  const figure = diskNow(run)?.figure;
  return figure ? wholeGb(figure.wholeProfileBytes) : null;
};

/** The disk, with what of it can go as the light end of what is used; none where Atlas offers nothing for it. */
export function DiskBar({ run }: { run: DiskRun | null }) {
  const t = useTranslations('workStatus.resources');
  const disk = run && diskNow(run);
  if (run?.isAnswered && !disk) return null;
  if (!disk) return <BarLine id="disk" name={t('disk')} used={null} total="" left={null} />;
  const { totalGb, freeGb, usedShare, tone } = diskFiguresOf(disk);
  const goes = totalGb === 0 ? 0 : Math.min(usedShare, (cacheGbOf(run) ?? 0) / totalGb);
  return (
    <BarLine id="disk" name={t('disk')} used={String(totalGb - freeGb)} total={`${totalGb} ${t('gb')}`} left={String(freeGb)} leftInk={tone === 'plain' ? undefined : FREE_INK[tone]}>
      <span className={cn('rounded-chip bg-[color:var(--work-part-unheld)]', SLIDE)} style={{ width: `${(usedShare - goes) * 100}%` }} />
      {goes > 0 ? <span className={cn('ml-0.5 min-w-1 rounded-micro bg-[color:var(--color-text-primary)]', SLIDE)} style={{ width: `${goes * 100}%` }} /> : null}
    </BarLine>
  );
}

/** How much build cache can go, from where the disk's bar begins, and the way to the view that clears it. */
export function DiskLine({ run, onCleanUp }: { run: DiskRun | null; onCleanUp: (() => void) | null }) {
  const t = useTranslations('workStatus.disk');
  const own = useTranslations('thisComputer');
  const disk = run && diskNow(run);
  // Its room is kept until the first answer, so what stands below does not move.
  if (!run?.isAnswered || !disk) return run?.isAnswered ? null : <div aria-hidden className="h-9.5" />;
  const cacheGb = cacheGbOf(run);
  const words = cacheGb === null ? (disk.isMeasuring ? t('measuring') : null) : cacheGb === 0 ? t('nothing') : t('line', { size: cacheGb });
  return (
    <div data-testid="computer-disk" className="flex h-9.5 items-center gap-3 whitespace-nowrap pl-51 pt-2.5 text-body leading-body tabular-nums text-[color:var(--color-text-primary)]">
      {cacheGb ? <ClearableMark /> : null}
      {words === null ? null : <span data-testid="computer-disk-line">{words}</span>}
      <Button size="sm" variant="ghost" data-testid="computer-open-clean-up" onClick={onCleanUp ?? undefined}>{own('view.cleanUp')}</Button>
    </div>
  );
}
