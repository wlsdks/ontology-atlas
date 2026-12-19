import { useEffect, useMemo } from 'react';

import { useLatestRef } from '@/shared/lib/use-latest-ref';
import type {
  FixRecord,
  PlaceId,
  WorkaroundProgress,
  WorkaroundReport,
  WorkaroundShape,
  WorkaroundWeek,
} from '@/shared/lib/workarounds';

import {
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
import type { FixAreaActions } from './FixArea';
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
  onSelect: (placeId: PlaceId | null) => void;
  fixes: readonly FixRecord[];
  runs: readonly FixRunView[];
  onPutOnMap: (folder: string) => void;
  onBack: () => void;
  agentReady: boolean;
  /** The ready agent's name and the provider what it reads goes to, for the lines that name them. */
  agent?: { name: string; provider: string } | null;
  /** A concept's title on the map; the folder stands in without one. */
  conceptName?: (conceptId: string) => string | undefined;
  /** The branch a fix would take, for `fixScope`; the line is left out without it. */
  fixBranch?: (placeId: PlaceId, shape: WorkaroundShape) => string | null;
  /** The week the strip shows instead of now (null: now), so the map can show that week's counts. */
  onWeekShown?: (week: WorkaroundWeek | null) => void;
}

/**
 * The workarounds lens over the Flat map: the lens panel at the left inset, the selected place's
 * inspector at the right inset, and the twelve-week strip along the bottom, or inside the panel
 * when few places are left. It renders and reports presses; it calls nothing in the app.
 */
export function WorkaroundsLens(props: WorkaroundsLensProps) {
  const { report, progress, selectedPlaceId, onSelect, fixes, runs, onPutOnMap, onBack, agentReady } = props;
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
  const nameOf = (row: Pick<LensRow, 'conceptId' | 'folder'>) => (row.conceptId ? (props.conceptName?.(row.conceptId) ?? row.folder) : row.folder);

  const strip =
    report === null || ready ? (
      <WeekStrip
        weeks={weeks}
        scale={stripScale(weeks, report?.total ?? 0)}
        counting={counting}
        replay={replay}
        fixedWaiting={fixedWaiting(fixes, runs)}
        mergedFewer={mergedFewer(fixes)}
        historyStart={report?.historyStart ?? null}
        now={report?.total ?? 0}
        eightWeeksAgo={weeks.length > EIGHT_WEEKS ? weeks[weeks.length - 1 - EIGHT_WEEKS]!.total : null}
        variant={calm ? 'main' : 'bar'}
      />
    ) : null;

  const selected = ready ? (report.places.find((place) => place.id === selectedPlaceId) ?? null) : null;

  return (
    <div data-testid="workarounds-lens" data-calm={calm || undefined} className="pointer-events-none absolute inset-0">
      <div className="absolute left-[var(--topology-index-inset)] top-[var(--topology-index-top)]">
        <LensPanel
          report={report}
          countingWeek={countingWeek}
          rows={rows}
          selectedPlaceId={selectedPlaceId}
          nameOf={nameOf}
          onSelect={onSelect}
          onBack={onBack}
          strip={calm ? strip : null}
        />
      </div>
      {selected ? (
        <div className="absolute right-[var(--topology-node-popover-right-inset)] top-[var(--topology-node-popover-top)]">
          <PlaceInspector
            place={selected}
            name={selected.conceptId ? nameOf(selected) : selected.folder}
            fixState={fixStateOf(selected.id, fixes, runs)}
            agentReady={agentReady}
            agent={props.agent ?? null}
            branchPreview={props.fixBranch ?? (() => null)}
            actions={props}
            onPutOnMap={onPutOnMap}
            onClose={() => onSelect(null)}
          />
        </div>
      ) : null}
      {!calm && strip ? (
        <div
          className={`${LENS_PANEL_FRAME} pointer-events-auto absolute bottom-[var(--topology-index-inset)] left-1/2 w-[min(560px,calc(100%_-_2*var(--topology-index-width)_-_4*var(--topology-index-inset)))] -translate-x-1/2 px-[var(--map-panel-pad)] py-3`}
        >
          {strip}
        </div>
      ) : null}
    </div>
  );
}
