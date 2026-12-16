import { useTranslations } from 'use-intl';

import type { MapCheckRow } from '@/features/library-rounds';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { controlClass } from '@/shared/ui/control-class';
import { Link } from '@/shared/ui/routing/link';

import { useUnrecordedText, WARNING_INK } from '../AutomationRunHistory';
import { useMapCheckSentences } from './use-map-check-sentences';

/**
 * The line under a map check's row, always there, so a state changes its words and not the row:
 * what the check is doing now, else what the last one found, with the way to the findings.
 */
export function MapCheckStatus({ row }: { row: MapCheckRow }) {
  const t = useTranslations('automations');
  const sentences = useMapCheckSentences();
  const unrecordedText = useUnrecordedText();
  const { now, last } = row;
  const said = last ? sentences(last.outcome) : null;
  const inProgress = now === 'working' || now === 'waiting' ? t(`mapCheck.${now}`) : null;
  const found = last !== null && 'totalFindings' in last.outcome && last.outcome.totalFindings > 0;
  return (
    <div data-testid="map-check-status" data-map-check-now={now} data-map-check-outcome={last?.outcome.kind}
      className="flex min-h-8 flex-col gap-2 md:flex-row md:items-center md:gap-6">
      <div role="status" className="min-w-0 flex-1 space-y-1">
        <p className="break-words text-pretty text-body text-[color:var(--color-text-primary)]">{inProgress ?? said?.result ?? t('noRuns')}</p>
        {inProgress === null && said ? said.notes.map((note) => (
          <p key={note} data-map-check-note className="break-words text-pretty text-body text-[color:var(--color-text-tertiary)]">{note}</p>
        )) : null}
        {last && row.unrecordedFiles.length > 0 ? (
          <p className={`break-words text-body ${WARNING_INK}`}>{unrecordedText({ endedAt: last.endedAt, files: row.unrecordedFiles })}</p>
        ) : null}
      </div>
      {found ? (
        <Link {...DESTINATION_ADDRESS.changes} data-testid="map-check-open-changes"
          className={controlClass({ shape: 'chip', size: 'md', hoverInk: 'strong', hoverSurface: 'lift', className: 'atlas-touch-floor flex-none self-start border-[color:var(--color-border-soft)] md:self-center' })}>
          {t('mapCheck.openChanges')}
        </Link>
      ) : null}
    </div>
  );
}
