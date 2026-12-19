import type { ReactNode } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import type { PlaceId, WorkaroundReport } from '@/shared/lib/workarounds';
import { Chip, Disclosure, RowButton } from '@/shared/ui';

import type { LensRow } from '../model/lens-model';
import { LENS_PANEL_FRAME } from './lens-frame';

/**
 * The lens's left inset: what the lens is, how it counts, and the ranked five, mapped and off-map
 * together. In the calm state the strip leads the panel, above the few places left.
 */
export function LensPanel({
  report,
  countingWeek,
  rows,
  selectedPlaceId,
  nameOf,
  onSelect,
  onBack,
  strip,
}: {
  report: WorkaroundReport | null;
  /** The week being counted, while the count runs. */
  countingWeek: number | null;
  rows: readonly LensRow[];
  selectedPlaceId: PlaceId | null;
  nameOf: (row: Pick<LensRow, 'conceptId' | 'folder'>) => string;
  onSelect: (placeId: PlaceId | null) => void;
  onBack: () => void;
  /** The calm state's strip: the panel's content, first under the header. */
  strip: ReactNode;
}) {
  const t = useTranslations('topology.workarounds');
  const format = useFormatter();
  const status = report?.status ?? 'ready';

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
            {strip ? <Zone>{strip}</Zone> : null}
            {countingWeek !== null ? (
              <Zone testId="workarounds-counting">
                <p role="status" className="text-label tabular-nums text-[color:var(--map-panel-text-secondary)]">
                  {t('chipCounting', { week: countingWeek })}
                </p>
              </Zone>
            ) : null}
            {report && report.total === 0 && countingWeek === null ? (
              <Zone testId="workarounds-empty" kind="none">
                <p className="text-body text-[color:var(--map-panel-text-secondary)]">{t('empty.none', { files: report.filesCounted })}</p>
              </Zone>
            ) : null}
            {rows.length > 0 ? (
              <Zone heading={t('listTitle')} testId="workarounds-list">
                <ol className="-mx-1 flex flex-col">
                  {rows.map((row) => {
                    const offMap = row.conceptId === null;
                    const selected = row.id === selectedPlaceId;
                    return (
                      <li key={row.id}>
                        <RowButton
                          size="sm"
                          active={selected}
                          hoverSurface="lift"
                          aria-pressed={selected}
                          data-testid="workarounds-row"
                          data-place={row.id}
                          data-rank={row.rank}
                          onClick={() => onSelect(selected ? null : row.id)}
                          className="w-full text-left"
                        >
                          <span className="w-3 shrink-0 font-mono text-label tabular-nums text-[color:var(--color-status-warning)]">{row.rank}</span>
                          <span className="flex min-w-0 flex-1 flex-col">
                            <span className={`line-clamp-2 [overflow-wrap:anywhere] ${offMap ? 'text-[color:var(--map-panel-text-secondary)]' : 'text-[color:var(--map-panel-text-primary)]'}`}>
                              {offMap ? t('offMapRow', { folder: row.folder }) : nameOf(row)}
                            </span>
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
            {report && (report.offMapTotal > 0 || report.unreadable > 0) ? (
              <Zone testId="workarounds-notes">
                {report.offMapTotal > 0 ? (
                  <p className="text-label leading-label text-[color:var(--map-panel-text-tertiary)]">
                    {t('offMapShare', { offMap: report.offMapTotal, total: report.total })}
                  </p>
                ) : null}
                {report.unreadable > 0 ? (
                  <p className="text-label leading-label text-[color:var(--map-panel-text-tertiary)]">{t('empty.unreadable', { count: report.unreadable })}</p>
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
