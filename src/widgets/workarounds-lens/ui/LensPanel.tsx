import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { PlaceId, WorkaroundReport, WorkaroundWeek } from '@/shared/lib/workarounds';
import { Disclosure } from '@/shared/ui';
import { MAP_PANEL_MORE, MapListPanel, MapPanelZone } from '@/shared/ui/surfaces/map-list-panel';

import { kindTotals, type ChangeDirection, type FixMark, type LensRow } from '../model/lens-model';
import { KindBreakdown } from './KindBreakdown';
import { PlaceRow } from './PlaceRow';

/** The count always spans these many weeks. */
const WEEKS_COUNTED = 12;

export const CHANGE_INK: Readonly<Record<ChangeDirection, string>> = {
  up: 'text-[color:var(--color-status-warning)]',
  down: 'text-[color:var(--color-success-text-a94)]',
  same: 'text-[color:var(--map-panel-text-secondary)]',
};

export interface ChangeOverWeeks {
  direction: ChangeDirection;
  amount: number;
  weeks: number;
}

/**
 * The lens's list: what the lens counts, the total and its change, the kinds of code counted, and the
 * places, mapped and off-map together: the ranked five and any other with a fix, then the rest behind
 * a press that says how many. A shown past week keeps to the total and places that week counted.
 */
export function LensPanel({
  report,
  countingWeek,
  rows,
  markOf,
  shownWeek,
  change,
  selectedPlaceId,
  nameOf,
  onSelect,
  onBack,
}: {
  report: WorkaroundReport | null;
  /** The week being counted, while the count runs. */
  countingWeek: number | null;
  rows: readonly LensRow[];
  markOf: (placeId: PlaceId) => FixMark | null;
  shownWeek: WorkaroundWeek | null;
  /** Null while the history is too short to compare with. */
  change: ChangeOverWeeks | null;
  selectedPlaceId: PlaceId | null;
  nameOf: (row: Pick<LensRow, 'conceptId' | 'folder'>) => string;
  onSelect: (placeId: PlaceId | null) => void;
  onBack: () => void;
}) {
  const t = useTranslations('topology.workarounds');
  const tTopology = useTranslations('topology');
  const status = report?.status ?? 'ready';
  const uncountable = status === 'noRepository' || status === 'noLanguage' ? status : null;
  const total = shownWeek ? shownWeek.total : (report?.total ?? null);
  const counted = !uncountable && countingWeek === null && total !== null;
  const none = counted && !shownWeek && total === 0;
  // Equal counts have no order to number, and none of them is the most.
  const ranked = new Set(rows.filter((row) => row.rank !== null).map((row) => row.count)).size > 1;
  const marked = rows.map((row) => ({ row, mark: markOf(row.id) }));
  const listed = marked.filter(({ row, mark }) => row.rank !== null || mark !== null);
  const rest = marked.filter(({ row, mark }) => row.rank === null && mark === null);
  const placeRow = ({ row, mark }: { row: LensRow; mark: FixMark | null }) => (
    <PlaceRow key={row.id} row={row} mark={mark} numbered={ranked} selected={row.id === selectedPlaceId} name={nameOf(row)} onSelect={onSelect} />
  );
  // A past week kept its places' counts, not their kinds.
  const kinds = report && !uncountable && !shownWeek ? kindTotals(report) : [];
  const unreadable = shownWeek ? 0 : (report?.unreadable ?? 0);

  return (
    <MapListPanel
      titleId="workarounds-lens-title"
      title={t('title')}
      line={t('what')}
      closeLabel={tTopology('controls.close')}
      onClose={onBack}
      data-testid="workarounds-lens-panel"
      data-status={report ? status : 'counting'}
      headerEnd={
        <>
          {countingWeek !== null && !uncountable ? <CountingWeeks week={countingWeek} /> : null}
          {counted ? (
            <p data-testid="workarounds-total" className="flex flex-wrap items-baseline gap-x-2 pt-2 text-body text-[color:var(--map-panel-text-primary)]">
              <span className="inline-flex items-baseline gap-1">
                {t.rich('total', { count: total, n: (figure: ReactNode) => <span className="font-mono text-display font-[var(--font-weight-strong)] tabular-nums">{figure}</span> })}
              </span>
              {none ? (
                <span className="text-label text-[color:var(--map-panel-text-secondary)]">{t('filesCounted', { files: report?.filesCounted ?? 0 })}</span>
              ) : change && !shownWeek ? (
                <span data-testid="workarounds-total-change" data-direction={change.direction} className={`text-label ${CHANGE_INK[change.direction]}`}>
                  {t('totalSince', { ...change })}
                </span>
              ) : null}
            </p>
          ) : null}
        </>
      }
      footer={
        uncountable || none || !report ? null : (
          <Disclosure summary={t('howTitle')} summaryTestId="workarounds-how" className="px-[var(--map-panel-pad)] py-2.5" summaryClassName={MAP_PANEL_MORE}>
            <p className="pt-1 text-label leading-label text-[color:var(--map-panel-text-tertiary)]">{t('howBody')}</p>
          </Disclosure>
        )
      }
    >
      {uncountable ? (
        <MapPanelZone data-testid="workarounds-empty" data-kind={uncountable}>
          <p className="text-body text-[color:var(--map-panel-text-secondary)]">{t(`empty.${uncountable}`)}</p>
        </MapPanelZone>
      ) : null}
      {kinds.length > 0 ? (
        <MapPanelZone heading={t('kinds')} data-testid="workarounds-kinds">
          <KindBreakdown totals={kinds} />
        </MapPanelZone>
      ) : null}
      {rows.length > 0 ? (
        <MapPanelZone heading={t(ranked ? 'listTitle' : 'listTitleEqual')} data-testid="workarounds-list">
          <ol className="flex flex-col">{listed.map(placeRow)}</ol>
          {rest.length > 0 ? (
            <Disclosure
              summary={t('morePlaces', { places: rest.length, count: rest.reduce((sum, { row }) => sum + row.count, 0) })}
              summaryTestId="workarounds-more"
              summaryClassName={MAP_PANEL_MORE}
              open={rest.some(({ row }) => row.id === selectedPlaceId)}
            >
              <ol className="flex flex-col pt-1">{rest.map(placeRow)}</ol>
            </Disclosure>
          ) : null}
        </MapPanelZone>
      ) : null}
      {unreadable > 0 ? (
        <MapPanelZone data-testid="workarounds-notes">
          <p className="text-label leading-label text-[color:var(--map-panel-text-tertiary)]">{t('empty.unreadable', { count: unreadable })}</p>
        </MapPanelZone>
      ) : null}
    </MapListPanel>
  );
}

function CountingWeeks({ week }: { week: number }) {
  const t = useTranslations('topology.workarounds');
  return (
    <div data-testid="workarounds-counting" className="flex flex-col gap-2 pt-3">
      <p role="status" className="text-label tabular-nums text-[color:var(--map-panel-text-secondary)]">{t('counting', { week })}</p>
      <div aria-hidden className="grid grid-cols-12 gap-1">
        {Array.from({ length: WEEKS_COUNTED }, (_, index) => (
          <span key={index} className={`h-1 rounded-full ${index < week ? 'bg-[color:var(--map-panel-text-tertiary)]' : 'bg-[color:var(--map-panel-divider)]'}`} />
        ))}
      </div>
    </div>
  );
}
