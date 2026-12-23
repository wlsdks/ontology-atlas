import type { ReactNode } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import type { PlaceId, WorkaroundReport, WorkaroundWeek } from '@/shared/lib/workarounds';
import { Chip, Disclosure, RowButton } from '@/shared/ui';

import { changeOver, offMapOfWeek, splitFolder, type LensRow } from '../model/lens-model';
import { LENS_PANEL_FRAME } from './lens-frame';

/**
 * The lens's left inset: what the lens is, how it counts, the total and its change, and the
 * ranked five, mapped and off-map together. A shown past week replaces the list and the shares with
 * that week's.
 */
export function LensPanel({
  report,
  countingWeek,
  rows,
  shownWeek,
  totalLine,
  selectedPlaceId,
  nameOf,
  onSelect,
  onBack,
}: {
  report: WorkaroundReport | null;
  /** The week being counted, while the count runs. */
  countingWeek: number | null;
  rows: readonly LensRow[];
  shownWeek: WorkaroundWeek | null;
  /** The total and its change over eight weeks; the calm strip headlines them itself. */
  totalLine: { now: number; eightWeeksAgo: number | null; since: string | null } | null;
  selectedPlaceId: PlaceId | null;
  nameOf: (row: Pick<LensRow, 'conceptId' | 'folder'>) => string;
  onSelect: (placeId: PlaceId | null) => void;
  onBack: () => void;
}) {
  const t = useTranslations('topology.workarounds');
  const format = useFormatter();
  const status = report?.status ?? 'ready';
  const change = totalLine ? changeOver(totalLine.now, totalLine.eightWeeksAgo) : null;
  const offMap = shownWeek ? offMapOfWeek(shownWeek) : (report?.offMapTotal ?? 0);
  const total = shownWeek ? shownWeek.total : (report?.total ?? 0);
  // Equal counts have no order to number, and none of them is the most.
  const ranked = new Set(rows.map((row) => row.count)).size > 1;
  const unreadable = shownWeek ? 0 : (report?.unreadable ?? 0);

  return (
    <section
      aria-labelledby="workarounds-lens-title"
      data-testid="workarounds-lens-panel"
      data-status={report ? status : 'counting'}
      className={`${LENS_PANEL_FRAME} pointer-events-auto flex max-h-[var(--map-inspector-max-height)] w-[var(--topology-index-width)] flex-col`}
    >
      <div className="min-h-0 overflow-y-auto">
        <header className="flex flex-col gap-2 px-[var(--map-panel-pad)] py-3">
          <div className="flex items-center gap-2">
            <h2 id="workarounds-lens-title" className="min-w-0 flex-1 truncate text-title font-[var(--font-weight-strong)] text-[color:var(--map-panel-text-primary)]">
              {t('title')}
            </h2>
            <Chip size="sm" hoverInk="strong" hoverSurface="lift" data-testid="workarounds-back" onClick={onBack}>
              {t('back')}
            </Chip>
          </div>
          <p className="text-label leading-label text-[color:var(--map-panel-text-secondary)]">{t('oneLine')}</p>
          <Disclosure summary={t('howTitle')} summaryTestId="workarounds-how">
            <p className="pt-1 text-label leading-label text-[color:var(--map-panel-text-tertiary)]">{t('howBody')}</p>
          </Disclosure>
        </header>

        {status === 'noRepository' || status === 'noLanguage' ? (
          <Zone testId="workarounds-empty" kind={status}>
            <p className="text-body text-[color:var(--map-panel-text-secondary)]">{t(`empty.${status}`)}</p>
          </Zone>
        ) : (
          <>
            {countingWeek !== null ? (
              <Zone testId="workarounds-counting">
                <p role="status" className="text-label tabular-nums text-[color:var(--map-panel-text-secondary)]">
                  {t('chipCounting', { week: countingWeek })}
                </p>
              </Zone>
            ) : null}
            {totalLine && !shownWeek ? (
              <Zone testId="workarounds-total">
                <p className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-body-lg font-[var(--font-weight-strong)] text-[color:var(--map-panel-text-primary)]">{t('chip', { count: totalLine.now })}</span>
                  {change && totalLine?.since ? <span data-testid="workarounds-total-change" className="text-label text-[color:var(--map-panel-text-tertiary)]">{t('chipSince', { ...change, since: totalLine.since })}</span> : null}
                </p>
              </Zone>
            ) : null}
            {report && report.total === 0 && countingWeek === null && !shownWeek ? (
              <Zone testId="workarounds-empty" kind="none">
                <p className="text-body text-[color:var(--map-panel-text-secondary)]">{t('empty.none', { files: report.filesCounted })}</p>
              </Zone>
            ) : null}
            {rows.length > 0 ? (
              <Zone heading={t(ranked ? 'listTitle' : 'listTitleEqual')} testId="workarounds-list">
                <ol className="-mx-1 flex flex-col">
                  {rows.map((row) => {
                    const isOffMap = row.conceptId === null;
                    const selected = row.id === selectedPlaceId;
                    const folder = splitFolder(row.folder);
                    return (
                      <li key={row.id}>
                        <RowButton
                          size="sm"
                          active={selected}
                          hoverSurface="lift"
                          aria-pressed={selected}
                          data-testid="workarounds-row"
                          data-place={row.id}
                          data-rank={ranked ? row.rank : undefined}
                          aria-label={isOffMap ? `${ranked ? `${row.rank} · ` : ''}${t('offMapRow', { folder: row.folder })} · ${format.number(row.count)}` : undefined}
                          onClick={() => onSelect(selected ? null : row.id)}
                          className="w-full text-left"
                        >
                          {ranked ? <span className="w-3 shrink-0 font-mono text-label tabular-nums text-[color:var(--color-status-warning)]">{row.rank}</span> : null}
                          <span className="flex min-w-0 flex-1 flex-col">
                            <span className="truncate text-[color:var(--map-panel-text-primary)]">{isOffMap ? folder.name : nameOf(row)}</span>
                            {isOffMap ? (
                              <span className="truncate text-caption text-[color:var(--map-panel-text-tertiary)]">{t('offMapWhere', { parent: folder.parent })}</span>
                            ) : null}
                            {row.growth !== null ? (
                              <span className="text-caption text-[color:var(--map-panel-text-tertiary)]">{t('rowGrowth', { count: row.growth })}</span>
                            ) : null}
                          </span>
                          <span className="shrink-0 font-mono text-label tabular-nums text-[color:var(--map-panel-text-secondary)]">{format.number(row.count)}</span>
                        </RowButton>
                      </li>
                    );
                  })}
                </ol>
              </Zone>
            ) : null}
            {report && (offMap > 0 || unreadable > 0) ? (
              <Zone testId="workarounds-notes">
                {offMap > 0 ? (
                  <p data-testid="workarounds-off-map-share" className="text-label leading-label text-[color:var(--map-panel-text-tertiary)]">
                    {t('offMapShare', { offMap, total })}
                  </p>
                ) : null}
                {unreadable > 0 ? (
                  <p className="text-label leading-label text-[color:var(--map-panel-text-tertiary)]">{t('empty.unreadable', { count: unreadable })}</p>
                ) : null}
              </Zone>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}

function Zone({ heading, testId, kind, children }: { heading?: string; testId?: string; kind?: string; children: ReactNode }) {
  return (
    <div data-testid={testId} data-kind={kind} className="flex flex-col gap-2 border-t border-[color:var(--map-panel-zone-divider)] px-[var(--map-panel-pad)] py-3">
      {heading ? <h3 className="text-label text-[color:var(--map-panel-text-tertiary)]">{heading}</h3> : null}
      {children}
    </div>
  );
}
