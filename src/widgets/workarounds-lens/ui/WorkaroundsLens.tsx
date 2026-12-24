import { useEffect, useMemo } from 'react';
import { useFormatter } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { weekEndDay, type FixRecord, type PlaceId, type WorkaroundProgress, type WorkaroundReport, type WorkaroundWeek } from '@/shared/lib/workarounds';

import {
  fixMarkOf,
  fixStateOf,
  fixedWaiting,
  isCalm,
  mergedFewer,
  rowsNow,
  rowsOfWeek,
  stripScale,
  weekOfLargestChange,
  type FixRunView,
  type LensRow,
} from '../model/lens-model';
import { useWeekReplay } from '../model/use-week-replay';
import type { FixAreaActions, LensAgent } from './FixArea';
import { LensPanel } from './LensPanel';
import { LENS_PANEL_FRAME } from './lens-frame';
import { PlaceInspector } from './PlaceInspector';
import { WeekStrip } from './WeekStrip';

/** The change the lens reports is over eight weeks; the last week is this one. */
const EIGHT_WEEKS = 8;

export interface WorkaroundsLensProps extends FixAreaActions {
  /** Null until the working tree is counted. */
  report: WorkaroundReport | null;
  /** The last progress while the count runs; null once it finished. */
  progress: WorkaroundProgress | null;
  selectedPlaceId: PlaceId | null;
  /** The map has no room for a place beside the list: the chosen place stands where the list stood. */
  placeReplacesList?: boolean;
  onSelect: (placeId: PlaceId | null) => void;
  fixes: readonly FixRecord[];
  runs: readonly FixRunView[];
  onPutOnMap: (folder: string) => void;
  onBack: () => void;
  agentReady: boolean;
  /** The ready agent, for the lines that name it and its provider; the fix press needs it. */
  agent: LensAgent;
  /** A concept's title on the map; its own name in the folder stands in without one, since two concepts can share their code's folder. */
  conceptName?: (conceptId: string) => string | undefined;
  /** The week the strip shows instead of now (null: now), so the map can show that week's counts. */
  onWeekShown?: (week: WorkaroundWeek | null) => void;
}

/**
 * The workarounds lens over the Flat map: the lens panel at the left inset, the selected place's
 * inspector at the right inset, and the twelve-week strip at the bottom centre, the large element
 * when few places are left. It renders and reports presses; it calls nothing in the app.
 */
export function WorkaroundsLens(props: WorkaroundsLensProps) {
  const { report, progress, selectedPlaceId, placeReplacesList, onSelect, fixes, runs, onPutOnMap, onBack, agentReady, agent } = props;
  const format = useFormatter();
  const weeks = useMemo(() => report?.weeks ?? [], [report]);
  const replay = useWeekReplay(weeks.length, weekOfLargestChange(weeks));
  const shownWeek = replay.shown === null ? null : (weeks[replay.shown] ?? null);

  const onWeekShown = useLatestRef(props.onWeekShown);
  useEffect(() => {
    onWeekShown.current?.(shownWeek);
  }, [shownWeek, onWeekShown]);

  const counting = report === null || progress !== null;
  const countingWeek = !counting ? null : progress?.kind === 'week' ? progress.index : 1;
  const ready = report?.status === 'ready';
  const rows: LensRow[] = !report || !ready ? [] : shownWeek ? rowsOfWeek(report, shownWeek) : rowsNow(report);
  const calm = !report || isCalm(report);
  const nameOf = (row: Pick<LensRow, 'conceptId' | 'folder'>) => (row.conceptId ? (props.conceptName?.(row.conceptId) ?? row.conceptId) : row.folder);
  const baseWeek = weeks.length > EIGHT_WEEKS && !counting ? weeks[weeks.length - 1 - EIGHT_WEEKS]! : null;
  const eightWeeksAgo = baseWeek?.total ?? null;
  /* The chip's words: a change dates from the day its baseline was counted. */
  const since = baseWeek ? format.dateTime(new Date(`${weekEndDay(baseWeek.weekStart)}T00:00:00Z`), { month: 'short', day: 'numeric', timeZone: 'UTC' }) : null;
  const selected = ready ? (report.places.find((place) => place.id === selectedPlaceId) ?? null) : null;

  return (
    <div data-testid="workarounds-lens" data-calm={calm || undefined} className="pointer-events-none absolute inset-0">
      <div className={cn('absolute left-[var(--topology-index-inset)] top-[var(--topology-index-top)]', selected && placeReplacesList && 'hidden')}>
        <LensPanel
          report={report}
          countingWeek={countingWeek}
          rows={rows}
          // A past week is counted as it was, before any fix of today.
          markOf={(placeId) => (shownWeek ? null : fixMarkOf(fixStateOf(placeId, fixes, runs)))}
          shownWeek={shownWeek}
          totalLine={ready && !calm && !counting ? { now: report.total, eightWeeksAgo, since } : null}
          selectedPlaceId={selectedPlaceId}
          nameOf={nameOf}
          onSelect={onSelect}
          onBack={onBack}
        />
      </div>
      {/* The map beside the list, ending one chrome row above its bottom row, which the camera group keeps. */}
      <div className={cn('@container/beside absolute bottom-[calc(var(--topology-relation-legend-bottom-inset)_+_var(--topology-index-legend-reserve))] left-[calc(var(--topology-index-width)_+_2*var(--topology-index-inset))] right-[var(--topology-node-popover-right-inset)] flex flex-col gap-4', placeReplacesList ? 'top-[var(--topology-index-top)]' : 'top-[var(--topology-node-popover-top)]')}>
        {selected ? (
          // Where the weeks reach under it, the place ends above them and scrolls.
          <div className={cn('right-0 top-0 flex min-h-0 flex-col self-end', calm ? '@min-[68.5rem]/beside:absolute' : '@min-[58.5rem]/beside:absolute')}>
            <PlaceInspector
              place={selected}
              since={since}
              name={nameOf(selected)}
              fixState={fixStateOf(selected.id, fixes, runs)}
              agentReady={agentReady}
              agent={agent}
              actions={props}
              onPutOnMap={onPutOnMap}
              onClose={() => onSelect(null)}
            />
          </div>
        ) : null}
        {report === null || ready ? (
          <div
            // The lens's camera fit frames the ranked concepts above the strip.
            data-map-fit-obstacle="bottom"
            className={cn(
              LENS_PANEL_FRAME,
              // Twelve weeks need this much to be read; with less the list alone says the total and its change.
              'pointer-events-auto mt-auto hidden w-full shrink-0 px-[var(--map-panel-pad)] @min-[15rem]/beside:block',
              calm ? 'max-w-[720px] py-4' : 'max-w-[560px] py-3',
            )}
          >
            <WeekStrip
              weeks={weeks}
              scale={stripScale(weeks, report?.total ?? 0)}
              counting={counting}
              replay={replay}
              fixedWaiting={fixedWaiting(fixes, runs)}
              mergedFewer={mergedFewer(fixes)}
              historyStart={report?.historyStart ?? null}
              now={report?.total ?? 0}
              size={calm ? 'large' : 'compact'}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}
