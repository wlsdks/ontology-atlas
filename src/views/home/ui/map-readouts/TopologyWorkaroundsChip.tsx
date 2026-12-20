import { useFormatter, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { ChromeChip } from '@/shared/ui';

import type { WorkaroundsChip } from '../../lib/workarounds/lens-marks';

/** A rise is worse and a fall better: the change takes the warning or the success ink. */
const CHANGE_INK = {
  up: 'text-[color:var(--color-status-warning)]',
  down: 'text-[color:var(--color-success-text-a94)]',
  same: 'text-[color:var(--color-text-tertiary)]',
} as const;

/**
 * The workarounds count in the map's top row: counting, then the total and its net change since the
 * Monday eight weeks back, named by its date, and the fixes waiting to merge. A press opens or closes
 * the lens, as `W` does.
 */
export function TopologyWorkaroundsChip({ chip, open, onToggle }: { chip: WorkaroundsChip; open: boolean; onToggle: () => void }) {
  const t = useTranslations('topology.workarounds');
  const format = useFormatter();
  if (chip.kind === 'counting') {
    return (
      <ChromeChip
        className="pointer-events-auto"
        data-testid="workarounds-chip"
        data-state="counting"
        aria-pressed={open}
        active={open}
        kbd="W"
        onClick={onToggle}
      >
        {t('chipCounting', { week: chip.week })}
      </ChromeChip>
    );
  }
  const change = chip.change;
  // A week start is a calendar date; read and written in UTC so no time zone moves it a day.
  const since = change ? format.dateTime(new Date(`${change.since}T00:00:00Z`), { month: 'short', day: 'numeric', timeZone: 'UTC' }) : null;
  const changeWords = change && since ? { direction: change.direction, amount: change.amount, since } : null;
  return (
    <ChromeChip
      className="pointer-events-auto"
      data-testid="workarounds-chip"
      data-state="ready"
      aria-pressed={open}
      title={changeWords ? t('chipLabelChange', { count: chip.count, ...changeWords }) : t('chipLabel', { count: chip.count })}
      active={open}
      kbd="W"
      onClick={onToggle}
    >
      {t('chip', { count: chip.count })}
      {changeWords ? (
        <>
          {' · '}
          <span data-testid="workarounds-chip-change" data-direction={changeWords.direction} className={cn(CHANGE_INK[changeWords.direction])}>
            {t('chipSince', changeWords)}
          </span>
        </>
      ) : null}
      {chip.fixesWaiting > 0 ? ` · ${t('chipFixWaiting', { count: chip.fixesWaiting })}` : null}
    </ChromeChip>
  );
}
