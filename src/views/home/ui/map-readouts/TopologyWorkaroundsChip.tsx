import { useEffect, type ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { ChromeSegment } from '@/shared/ui/controls/chrome-group';
import { Tooltip } from '@/shared/ui/hints/tooltip';

import type { WorkaroundsChip } from '../../lib/workarounds/lens-marks';

/** A rise is worse and a fall better: the change takes the warning or the success ink. */
const CHANGE_INK = {
  up: 'text-[color:var(--color-status-warning)]',
  down: 'text-[color:var(--color-success-text-a94)]',
  same: 'text-[color:var(--color-text-tertiary)]',
} as const;

/** Each piece folds by its name in the map toolbar's `data-toolbar-folded` (`use-toolbar-fold.ts`). */
const CHIP_CLASS =
  'pointer-events-auto whitespace-nowrap group-data-[toolbar-folded~=workaround-chip]/map-toolbar:hidden group-data-[toolbar-folded~=workaround-detail]/map-toolbar:[&>[data-chip-kbd]]:hidden';
const DETAIL_CLASS = 'group-data-[toolbar-folded~=workaround-detail]/map-toolbar:hidden';
const WORD_CLASS = 'group-data-[toolbar-folded~=workaround-word]/map-toolbar:hidden';
const LEFT_CLASS = 'hidden tabular-nums group-data-[toolbar-folded~=workaround-word]/map-toolbar:inline';

/**
 * The chip `folder` shows: the last count this session finished until a new one is ready, so coming
 * back to the map neither counts again before the reader nor moves the chips beside it.
 */
export function useKeptWorkaroundsChip(folder: string | null, chip: WorkaroundsChip | null): WorkaroundsChip | null {
  const [kept, keep] = useArrivalMemory<WorkaroundsChip | null>(folder && `${folder}:workarounds-chip`, null);
  const settled = chip?.kind === 'counting' ? kept : chip;
  const moved = JSON.stringify(settled) !== JSON.stringify(kept);
  useEffect(() => {
    if (moved) keep(settled);
  }, [moved, settled, keep]);
  return chip?.kind === 'counting' ? (kept ?? chip) : chip;
}

/**
 * The workarounds count in the map's top row: counting, then the total and its net change over the
 * weeks compared, and the fixes waiting to merge. A press opens or closes
 * the lens, as `W` does.
 */
export function TopologyWorkaroundsChip({ chip, open, mapPanelOpen, onToggle }: {
  chip: WorkaroundsChip;
  open: boolean;
  /** A list stands on the map, which the hint would cover. */
  mapPanelOpen: boolean;
  onToggle: () => void;
}) {
  const t = useTranslations('topology.workarounds');
  const hinted = (segment: ReactNode) => <Tooltip content={t('what')} side="bottom" showsWhen={() => !mapPanelOpen}>{segment}</Tooltip>;
  const shared = { className: CHIP_CLASS, 'data-testid': 'workarounds-chip', 'aria-pressed': open, active: open, kbd: 'W', icon: <TriangleAlert aria-hidden />, onClick: onToggle };
  if (chip.kind === 'counting') {
    const words = t('chipCounting', { week: chip.week });
    return hinted(
      <ChromeSegment {...shared} data-state="counting" aria-label={words}>
        <span className={WORD_CLASS}>{words}</span>
        <span className={LEFT_CLASS}>…</span>
      </ChromeSegment>,
    );
  }
  const change = chip.change;
  const label = change ? t('chipLabelChange', { count: chip.count, ...change }) : t('chipLabel', { count: chip.count });
  return hinted(
    <ChromeSegment {...shared} data-state="ready" aria-label={label}>
      <span className={WORD_CLASS}>{t('chip', { count: chip.count })}</span>
      <span className={DETAIL_CLASS}>
        {change ? (
          <>
            {' · '}
            <span data-testid="workarounds-chip-change" data-direction={change.direction} className={cn(CHANGE_INK[change.direction])}>
              {t('chipSince', change)}
            </span>
          </>
        ) : null}
        {chip.fixesWaiting > 0 ? ` · ${t('chipFixWaiting', { count: chip.fixesWaiting })}` : null}
      </span>
      <span className={LEFT_CLASS}>{chip.count}</span>
    </ChromeSegment>,
  );
}
