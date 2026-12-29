import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { DiskBlock, diskFiguresOf, diskNow, FREE_INK, type DiskRun, type Monitor } from '@/widgets/work-monitor';

import { BarLine } from './LoadBar';

const SLIDE = 'h-full transition-[width] duration-[var(--motion-settle)] ease-[var(--motion-ease)] motion-reduce:transition-none';

/** The disk, with what of it can go as the light end of what is used; none where Atlas offers nothing for it. */
export function DiskBar({ run }: { run: DiskRun | null }) {
  const t = useTranslations('workStatus.resources');
  const disk = run && diskNow(run);
  if (run?.isAnswered && !disk) return null;
  if (!disk) return <BarLine id="disk" name={t('disk')} used={null} total="" left={null} />;
  const { totalGb, freeGb, usedShare, clearableShare, tone } = diskFiguresOf(disk);
  return (
    <BarLine id="disk" name={t('disk')} used={String(totalGb - freeGb)} total={`${totalGb} ${t('gb')}`} left={String(freeGb)} leftInk={tone === 'plain' ? undefined : FREE_INK[tone]}>
      <span className={cn('rounded-chip bg-[color:var(--work-part-unheld)]', SLIDE)} style={{ width: `${(usedShare - clearableShare) * 100}%` }} />
      {clearableShare > 0 ? <span className={cn('ml-0.5 min-w-1 rounded-micro bg-[color:var(--color-text-primary)]', SLIDE)} style={{ width: `${clearableShare * 100}%` }} /> : null}
    </BarLine>
  );
}

/** What can go of the disk, from where its bar begins. */
export const DiskLine = ({ run, monitor }: { run: DiskRun; monitor: Monitor }) => (
  <div data-testid="computer-disk" className="pl-51 pt-2.5 empty:pt-0"><DiskBlock monitor={monitor} run={run} place="page" /></div>
);
