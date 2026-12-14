import { useId, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { CircleDashed, FileDiff, FileQuestion, UserRoundPen } from 'lucide-react';
import { docsVaultAddress } from '@/entities/docs-vault';
import { topologyFocusAddress } from '@/entities/project';
import type { MapEvidenceAvailability } from '@/features/vault-ontology';
import { controlClass } from '@/shared/ui/control-class';
import { Link } from '@/shared/ui/routing/link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import type { Recheck, RecheckReason, RecheckRow } from '../../model/recheck';

const ACTION = controlClass({ shape: 'chip', size: 'sm', hoverSurface: 'lift', hoverInk: 'strong', className: 'border-[color:var(--color-border-soft)]' });

const MARKS: Record<RecheckReason, ReactNode> = {
  raised: <UserRoundPen size={ICON_SIZE.sm} aria-hidden />,
  'changed-since-review': <CircleDashed size={ICON_SIZE.sm} aria-hidden />,
  stale: <FileDiff size={ICON_SIZE.sm} aria-hidden />,
  unverifiable: <FileQuestion size={ICON_SIZE.sm} aria-hidden />,
};

/** Evidence states that a connected code folder would turn into a comparison; `reading` waits and `app-only` has no Git. */
const UNMEASURED: ReadonlySet<MapEvidenceAvailability> = new Set(['no-paths', 'unreadable']);

/**
 * What to recheck in the open folder, the first answer of Changes: a group per reason, each row
 * naming its concept with the two next steps, its document and its place on the map.
 */
export function RecheckSection({ recheck, availability, reading }: { recheck: Recheck; availability: MapEvidenceAvailability; reading: boolean }) {
  const t = useTranslations('changeBriefing.recheck');
  const headingId = useId();
  const unmeasured = UNMEASURED.has(availability);
  const header = (reason: RecheckReason, count: number) =>
    reason === 'raised' ? t('raisedHeader', { count })
      : reason === 'changed-since-review' ? t('changedHeader', { count })
        : reason === 'unverifiable' ? t('unverifiableHeader', { count })
          : t('staleHeader', { count });
  return <section aria-labelledby={headingId} aria-busy={reading} data-testid="recheck-section" data-recheck-total={reading ? undefined : recheck.total} className="space-y-4">
    <h2 id={headingId} className="flex items-baseline gap-2 text-title font-[var(--font-weight-strong)]">
      {t('title')}
      <span className="font-mono text-body tabular-nums text-[color:var(--color-text-tertiary)]">{reading ? '…' : recheck.total}</span>
    </h2>
    {recheck.groups.map(group => <div key={group.reason} data-testid="recheck-group" data-reason={group.reason} className="space-y-1">
      <h3 className="flex items-center gap-1.5 text-label tabular-nums text-[color:var(--color-text-tertiary)]">{MARKS[group.reason]}{header(group.reason, group.rows.length)}</h3>
      <ul className="divide-y divide-[color:var(--color-border-soft)] border-y border-[color:var(--color-border-soft)]">
        {group.rows.map(row => <li key={`${row.reason}:${row.nodeId ?? row.docSlug}`}><RecheckRowItem row={row} /></li>)}
      </ul>
    </div>)}
    {!reading && recheck.total === 0 && !unmeasured && availability !== 'reading'
      ? <p data-testid="recheck-empty" className="text-body text-[color:var(--color-text-secondary)]">{t('empty')}</p>
      : null}
    {unmeasured ? <p data-testid="recheck-unmeasured" className="text-body text-[color:var(--color-text-secondary)]">{t('unmeasured')}</p> : null}
  </section>;
}

function RecheckRowItem({ row }: { row: RecheckRow }) {
  const reach = useTranslations('changeDigest.reach');
  const t = useTranslations('changeBriefing.recheck');
  const note =
    row.reason === 'raised' ? row.note
      : row.reason === 'changed-since-review' ? (row.reviewedBy ? t('changedBy', { name: row.reviewedBy }) : t('changedPlain'))
        : row.reason === 'unverifiable' ? t('unverifiablePlain')
          : null;
  return <div data-testid="recheck-row" data-reason={row.reason} className="flex min-h-12 flex-wrap items-center gap-x-4 gap-y-1 py-2">
    <div className="min-w-0 flex-1">
      <p className="truncate text-body text-[color:var(--color-text-primary)]" title={row.name}>{row.name}</p>
      {note ? <p className="line-clamp-2 text-label text-[color:var(--color-text-tertiary)] [word-break:keep-all]">{note}</p> : null}
      {row.path ? <p className="truncate text-label text-[color:var(--color-text-tertiary)]" title={row.path}>
        <code className="font-mono">{row.path}</code>{row.pathGone ? ` · ${t('fileGone')}` : null}
      </p> : null}
    </div>
    <div className="flex shrink-0 flex-wrap gap-2">
      {row.docSlug !== null ? <Link {...docsVaultAddress({ slug: row.docSlug })} aria-label={reach('openDocumentLabel', { concept: row.name })} className={ACTION}>{reach('openDocument')}</Link> : null}
      {row.nodeId !== null ? <Link {...topologyFocusAddress(row.nodeId)} aria-label={reach('showOnMapLabel', { concept: row.name })} className={ACTION}>{reach('showOnMap')}</Link> : null}
    </div>
  </div>;
}
