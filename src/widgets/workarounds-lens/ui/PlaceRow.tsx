import { useTranslations } from 'use-intl';

import type { PlaceId } from '@/shared/lib/workarounds';
import { StateMark, type StateShape } from '@/shared/ui/marks/state-mark';
import { MAP_PANEL_ROW, MAP_PANEL_ROW_CHOSEN } from '@/shared/ui/surfaces/map-list-panel';
import { cn } from '@/shared/lib/cn';

import { splitFolder, type FixMark, type LensRow } from '../model/lens-model';

const MARK_SHAPE: Readonly<Record<FixMark, StateShape>> = {
  working: 'half',
  checking: 'half',
  merged: 'check',
  waitingMerge: 'diamond',
  notCounted: 'diamond',
  notCountedYet: 'diamond',
  stopped: 'diamond',
  notStarted: 'diamond',
  worktreeGone: 'diamond',
};

/** One counted place: its number among the first five, its name, where its code is or how its fix stands, and its count. */
export function PlaceRow({
  row,
  mark,
  numbered,
  selected,
  name,
  onSelect,
}: {
  row: LensRow;
  mark: FixMark | null;
  /** Whether the five carry their numbers; a place after them keeps the room of one. */
  numbered: boolean;
  selected: boolean;
  name: string;
  onSelect: (placeId: PlaceId | null) => void;
}) {
  const t = useTranslations('topology.workarounds');
  const isOffMap = row.conceptId === null;
  const folder = splitFolder(row.folder);
  const number = numbered ? row.rank : null;
  const markWord = mark ? t(`rowFix.${mark}`) : null;
  const count = t('codeCount', { count: row.count });
  const where = isOffMap ? [folder.parent, t('notOnMap')].filter(Boolean).join(' · ') : row.folder && `${row.folder}/`;
  return (
    <li>
      <button
        type="button"
        aria-pressed={selected}
        data-testid="workarounds-row"
        data-place={row.id}
        data-rank={number ?? undefined}
        aria-label={isOffMap ? [number, t('offMapRow', { folder: row.folder }), markWord, count].filter((part) => part !== null).join(' · ') : undefined}
        onClick={() => onSelect(selected ? null : row.id)}
        className={cn(MAP_PANEL_ROW, 'h-[42px]', selected && MAP_PANEL_ROW_CHOSEN)}
      >
        {numbered ? <span className="w-3 shrink-0 font-mono text-label tabular-nums text-[color:var(--color-status-warning)]">{number}</span> : null}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-body text-[color:var(--map-panel-text-primary)]">{isOffMap ? folder.name : name}</span>
          {mark ? (
            <span data-testid="workarounds-row-fix" data-mark={mark} className="flex min-w-0 items-center gap-1.5 text-caption text-[color:var(--map-panel-text-secondary)]">
              <StateMark shape={MARK_SHAPE[mark]} size={10} />
              <span className="truncate">{markWord}</span>
            </span>
          ) : where ? (
            <span className="truncate text-caption text-[color:var(--map-panel-text-tertiary)]">{where}</span>
          ) : null}
        </span>
        <span className="shrink-0 font-mono text-label tabular-nums text-[color:var(--map-panel-text-secondary)]">{count}</span>
      </button>
    </li>
  );
}
