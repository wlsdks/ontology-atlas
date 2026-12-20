import { useTranslations } from 'use-intl';

import { ChromeChip } from '@/shared/ui';

import type { WorkaroundsChip } from '../../lib/workarounds/lens-marks';

/**
 * The workarounds count in the map's top row: counting, then the total and its change over eight
 * weeks, and the fixes waiting to merge. A press opens or closes the lens, as `W` does.
 */
export function TopologyWorkaroundsChip({ chip, open, onToggle }: { chip: WorkaroundsChip; open: boolean; onToggle: () => void }) {
  const t = useTranslations('topology.workarounds');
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
  const parts = [
    t('chip', { count: chip.count }),
    chip.change ? t('chipChange', { direction: chip.change.direction, amount: chip.change.amount }) : null,
    chip.fixesWaiting > 0 ? t('chipFixWaiting', { count: chip.fixesWaiting }) : null,
  ].filter((part): part is string => part !== null);
  return (
    <ChromeChip
      className="pointer-events-auto"
      data-testid="workarounds-chip"
      data-state="ready"
      aria-pressed={open}
      title={t('chipLabel', { count: chip.count })}
      active={open}
      kbd="W"
      onClick={onToggle}
    >
      {parts.join(' · ')}
    </ChromeChip>
  );
}
