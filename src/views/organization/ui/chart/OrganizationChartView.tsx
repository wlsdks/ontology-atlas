import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type {
  ChartHold,
  OrganizationChart,
  OverviewDocument,
} from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { firstOpenRoom, isFolded } from '../../model/chart-folding';
import { chartLight, nextPress, samePress, type ChartPress } from '../../model/chart-press';
import { balancedColumns } from '../../model/chart-columns';
import { chartFloor } from '../../model/chart-rooms';
import type { BriefLineTarget } from '../MeetingBriefSections';
import { ChartLineOverlay } from './ChartLineOverlay';
import { ChartPressContext, TILE_GRID } from './chart-press-context';
import { ChartRestPanel, GoalsPanel, RoomPanel, SeatPanel, StanceLegend } from './ChartPanels';
import { GoalStrip } from './GoalStrip';
import { HeldByNoOneTray } from './HeldByNoOneTray';
import { RoomBlock, type RoomFolding } from './RoomBlock';
import { SeatTile } from './SeatTile';
import { useChartRovingFocus } from './use-chart-roving-focus';
import { useFloorColumns } from './use-floor-columns';

/** The relation a way of holding is written as, which the document's detail marks. */
const RELATION_OF_HOLD: Record<ChartHold, string> = {
  decides: 'decided_by',
  owns: 'owned_by',
  opensAccess: 'access_granted_by',
  does: 'done_by',
};

/** Where the panel shows a document the chart has no place for: opened from a line or an answer. */
type PanelDocument = BriefLineTarget;

const NO_LINES: readonly never[] = [];

/** The floor's grid for one, two or three columns of rooms, each column of equal width. */
const COLUMN_GRID: Record<number, string> = { 1: 'grid-cols-1', 2: 'grid-cols-2', 3: 'grid-cols-3' };

const editable = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

/**
 * The org chart: the goal strip along the top, the rooms on the floor, "Not placed" beside the tray,
 * and on the right the screen's detail panel. A press dims what it does not light and draws its few
 * lines; the same press again, the empty floor or Escape returns to rest. Past `FOLD_ABOVE_SEATS`
 * seats the rooms are folded and one is open.
 */
export function OrganizationChartView({
  chart,
  rootPath,
  turnRunning,
  documents,
  titleOf,
  relationLabel,
  answerLabel,
  renderDocument,
  onAddToMeeting,
}: {
  chart: OrganizationChart;
  rootPath: string;
  turnRunning: boolean;
  documents: ReadonlyMap<string, OverviewDocument>;
  titleOf: (slug: string) => string;
  relationLabel: (says: string) => string;
  answerLabel: (says: string, answer: string) => string;
  /** The screen's ordinary detail of a document, its answer links calling `onShowDocument`. */
  renderDocument: (target: PanelDocument, onShowDocument: (slug: string) => void) => ReactNode;
  onAddToMeeting: (slug: string) => void;
}) {
  const t = useTranslations('organization');
  const floor = useMemo(() => chartFloor(chart), [chart]);
  const folded = isFolded(chart.seats.length);
  const [press, setPress] = useState<ChartPress | null>(null);
  const [allGoals, setAllGoals] = useState(false);
  const [panelDocument, setPanelDocument] = useState<PanelDocument | null>(null);
  const [openRoom, setOpenRoom] = useState<string | null>(() => firstOpenRoom(floor.rooms));
  const light = useMemo(() => chartLight(chart, floor, press), [chart, floor, press]);
  const folding: RoomFolding = { folded, openRoom };

  const unitsBySlug = useMemo(() => new Map(chart.units.map((unit) => [unit.slug, unit])), [chart]);
  const seatsBySlug = useMemo(() => new Map(chart.seats.map((seat) => [seat.slug, seat])), [chart]);
  const holdOf = useMemo(() => {
    const bySlug = new Map<string, ChartHold>();
    for (const place of [...chart.units, ...chart.seats]) for (const holding of place.holds) if (!bySlug.has(holding.slug)) bySlug.set(holding.slug, holding.hold);
    for (const holding of chart.heldByNoOne) if (!bySlug.has(holding.slug)) bySlug.set(holding.slug, holding.hold);
    return bySlug;
  }, [chart]);

  const rest = () => {
    setPress(null);
    setAllGoals(false);
    setPanelDocument(null);
  };
  const pressOn = (pressed: ChartPress) => {
    setAllGoals(false);
    // A seat pressed again while its panel shows a document from its brief returns to the seat.
    if (panelDocument && samePress(press, pressed)) {
      setPanelDocument(null);
      return;
    }
    setPanelDocument(null);
    const unit = pressed.kind === 'room' ? unitsBySlug.get(pressed.slug) : undefined;
    if (unit && folded && unit.seats > 0 && openRoom !== unit.slug) {
      setOpenRoom(unit.slug);
      setPress(null);
      return;
    }
    setPress((current) => nextPress(current, pressed));
  };
  const showDocument = (slug: string) => {
    if (seatsBySlug.has(slug)) pressOn({ kind: 'seat', slug });
    else if (unitsBySlug.has(slug)) pressOn({ kind: 'room', slug });
    else if (chart.goals.some((goal) => goal.slug === slug)) pressOn({ kind: 'goal', slug });
    else if (holdOf.has(slug)) pressOn({ kind: 'holding', slug });
    else setPanelDocument({ slug, relation: null, questions: false });
  };

  const hasState = press !== null || allGoals || panelDocument !== null;
  useEffect(() => {
    if (!hasState) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || editable(event.target)) return;
      // Escape inside a dialog or the agent's dock belongs to them.
      if (event.target instanceof Element && event.target.closest('[role="dialog"], [data-testid="acp-chat-panel"]')) return;
      setPress(null);
      setAllGoals(false);
      setPanelDocument(null);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [hasState]);

  const floorRef = useRef<HTMLDivElement | null>(null);
  const roving = useChartRovingFocus(floorRef);
  const columnCount = useFloorColumns(floorRef);
  const columns = useMemo(() => balancedColumns(floor.rooms, columnCount), [floor.rooms, columnCount]);
  const pressFloor = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target instanceof Element && event.target.closest('button, a')) return;
    if (hasState) rest();
  };

  const panel = (() => {
    if (panelDocument) return renderDocument(panelDocument, showDocument);
    if (allGoals) return <GoalsPanel goals={chart.goals} />;
    if (!press) return <ChartRestPanel />;
    if (press.kind === 'seat') {
      const seat = seatsBySlug.get(press.slug);
      if (!seat) return <ChartRestPanel />;
      return (
        <SeatPanel
          key={seat.slug}
          seat={seat}
          unitTitle={seat.unit ? unitsBySlug.get(seat.unit)?.title ?? null : null}
          rootPath={rootPath}
          turnRunning={turnRunning}
          documents={documents}
          titleOf={titleOf}
          relationLabel={relationLabel}
          answerLabel={answerLabel}
          onOpenLine={setPanelDocument}
          onAddToMeeting={onAddToMeeting}
        />
      );
    }
    if (press.kind === 'room') {
      return <RoomPanel holds={unitsBySlug.get(press.slug)?.holds ?? []} detail={renderDocument({ slug: press.slug, relation: null, questions: false }, showDocument)} />;
    }
    if (press.kind === 'goal') {
      return (
        <div className="flex min-w-0 flex-col gap-3">
          <StanceLegend />
          {renderDocument({ slug: press.slug, relation: null, questions: false }, showDocument)}
        </div>
      );
    }
    const hold = holdOf.get(press.slug);
    return renderDocument({ slug: press.slug, relation: hold ? RELATION_OF_HOLD[hold] : null, questions: false }, showDocument);
  })();

  const notPlaced = floor.notPlaced;
  const hasNotPlaced = notPlaced.units.length > 0 || notPlaced.seats.length > 0;

  return (
    <ChartPressContext.Provider value={{ light, press: pressOn }}>
      <div data-testid="organization-chart" data-chart-folded={folded || undefined} data-chart-pressed={press ? `${press.kind}:${press.slug}` : undefined} className="@container/chart min-w-0">
        <div className="grid min-w-0 gap-8 @[60rem]/chart:grid-cols-[minmax(0,1fr)_22rem] @[96rem]/chart:grid-cols-[minmax(0,1fr)_24rem]">
          <div
            ref={floorRef}
            data-testid="organization-chart-floor"
            onClick={pressFloor}
            onFocus={roving.onFocus}
            onKeyDown={roving.onKeyDown}
            className="@container/floor relative flex min-w-0 flex-col gap-5"
          >
            <GoalStrip goals={chart.goals} allGoalsOpen={allGoals} onAllGoals={() => {
              setPress(null);
              setPanelDocument(null);
              setAllGoals((open) => !open);
            }} />
            <div
              role="group"
              aria-label={t('view.chart')}
              data-chart-region="floor"
              data-testid="organization-chart-columns"
              className={cn('grid min-w-0 items-start gap-4', COLUMN_GRID[columns.length] ?? COLUMN_GRID[1])}
            >
              {/* Each column in document order top to bottom, so the arrow keys follow what is seen. */}
              {columns.map((column, index) => (
                <div key={index} data-testid="organization-chart-column" className="flex min-w-0 flex-col gap-4">
                  {column.map((room) => <RoomBlock key={room.unit.slug} room={room} depth={0} folding={folding} />)}
                </div>
              ))}
            </div>
            {hasNotPlaced || chart.heldByNoOne.length > 0 ? (
              <div className="grid min-w-0 items-start gap-4 border-t border-[color:var(--color-divider)] pt-4 @[46rem]/floor:grid-cols-2">
                {hasNotPlaced ? (
                  <div
                    role="group"
                    aria-label={t('chart.notPlaced')}
                    data-chart-region="floor"
                    data-testid="organization-chart-not-placed"
                    className="flex min-w-0 flex-col gap-2 rounded-panel border border-dashed border-[color:var(--color-text-quaternary)] p-3"
                  >
                    <p className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t('chart.notPlaced')}</p>
                    <div className={TILE_GRID}>
                      {notPlaced.units.map((unit) => (
                        <RoomBlock key={unit.slug} room={{ unit, rooms: [], seats: [], seatCount: 0 }} depth={1} folding={folding} />
                      ))}
                      {notPlaced.seats.map((seat) => <SeatTile key={seat.slug} seat={seat} />)}
                    </div>
                  </div>
                ) : <span aria-hidden />}
                <HeldByNoOneTray holdings={chart.heldByNoOne} />
              </div>
            ) : null}
            <ChartLineOverlay rootRef={floorRef} lines={light?.lines ?? NO_LINES} />
          </div>
          <aside
            aria-live="polite"
            data-testid="organization-chart-aside"
            className={cn(
              'atlas-scroll-quiet min-w-0 border-t border-[color:var(--color-divider)] pt-6',
              '@[60rem]/chart:sticky @[60rem]/chart:top-19 @[60rem]/chart:max-h-[calc(100dvh-6rem)] @[60rem]/chart:self-start @[60rem]/chart:overflow-y-auto @[60rem]/chart:border-t-0 @[60rem]/chart:border-l @[60rem]/chart:pt-0 @[60rem]/chart:pl-6',
            )}
          >
            {panel}
          </aside>
        </div>
      </div>
    </ChartPressContext.Provider>
  );
}
