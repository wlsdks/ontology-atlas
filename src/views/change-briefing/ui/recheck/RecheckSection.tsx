import { useId, useRef, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { CircleDashed, FileDiff, FileQuestion, FileX, TextSearch, UserRoundPen } from 'lucide-react';
import { docsVaultAddress } from '@/entities/docs-vault';
import { topologyFocusAddress } from '@/entities/project';
import type { MapEvidenceAvailability } from '@/features/vault-ontology';
import { Button } from '@/shared/ui';
import { badgeClass } from '@/shared/ui/badge-class';
import { controlClass } from '@/shared/ui/control-class';
import { Link } from '@/shared/ui/routing/link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { MAP_CHECK_REASONS, type RecheckGroup, type RecheckReason, type RecheckRow } from '../../model/recheck';
import type { RecheckReading } from '../../model/use-recheck';
import { PAGE_SIZE } from '../digest/DigestGroups';
import { MapCheckFindings } from './MapCheckFindings';

const ACTION = controlClass({ shape: 'chip', size: 'sm', hoverSurface: 'lift', hoverInk: 'strong', className: 'border-[color:var(--color-border-soft)]' });

const MARKS: Record<RecheckReason, ReactNode> = {
  raised: <UserRoundPen size={ICON_SIZE.sm} aria-hidden />,
  'changed-since-review': <CircleDashed size={ICON_SIZE.sm} aria-hidden />,
  stale: <FileDiff size={ICON_SIZE.sm} aria-hidden />,
  unverifiable: <FileQuestion size={ICON_SIZE.sm} aria-hidden />,
  'names-gone': <FileX size={ICON_SIZE.sm} aria-hidden />,
  'area-behind': <TextSearch size={ICON_SIZE.sm} aria-hidden />,
};

const HEADER_KEYS = {
  raised: 'raisedHeader',
  'changed-since-review': 'changedHeader',
  stale: 'staleHeader',
  unverifiable: 'unverifiableHeader',
  'names-gone': 'namesGoneHeader',
  'area-behind': 'areaBehindHeader',
} as const satisfies Record<RecheckReason, string>;

const GONE_FILES_SHOWN = 3;

/** Evidence states that a connected code folder would turn into a comparison; `reading` waits and `app-only` has no Git. */
const UNMEASURED: ReadonlySet<MapEvidenceAvailability> = new Set(['no-paths', 'unreadable']);

/**
 * What to recheck in the open folder, the first answer of Changes: a group per reason, each row
 * naming its concept with the two next steps, its document and its place on the map.
 */
export function RecheckSection({ recheck, availability, reading, mapCheck }: RecheckReading) {
  const t = useTranslations('changeBriefing.recheck');
  const headingId = useId();
  const unmeasured = UNMEASURED.has(availability);
  const nothingIsDue = !reading && recheck.total === 0 && !unmeasured && availability !== 'reading' && mapCheck?.found.state !== 'failed';
  const groupsOf = (fromMapCheck: boolean) => recheck.groups.filter((group) => MAP_CHECK_REASONS.has(group.reason) === fromMapCheck)
    .map((group) => <RecheckGroupList key={group.reason} group={group} />);
  return <section aria-labelledby={headingId} aria-busy={reading} data-testid="recheck-section" data-recheck-total={reading ? undefined : recheck.total} className="space-y-4">
    <h2 id={headingId} className="flex items-baseline gap-2 text-title font-[var(--font-weight-strong)]">
      {t('title')}
      <span className="font-mono text-body tabular-nums text-[color:var(--color-text-tertiary)]">{reading ? '…' : recheck.total}</span>
    </h2>
    {groupsOf(false)}
    {nothingIsDue ? <p data-testid="recheck-empty" className="text-body text-[color:var(--color-text-secondary)]">{t('empty')}</p> : null}
    {unmeasured ? <p data-testid="recheck-unmeasured" className="text-body text-[color:var(--color-text-secondary)]">{t('unmeasured')}</p> : null}
    {mapCheck ? <MapCheckFindings mapCheck={mapCheck}>{groupsOf(true)}</MapCheckFindings> : null}
  </section>;
}

/** A group draws `PAGE_SIZE` rows at a time, so a list of thousands costs what its first page does. */
function RecheckGroupList({ group }: { group: RecheckGroup }) {
  const t = useTranslations('changeBriefing.recheck');
  const tDigest = useTranslations('changeDigest');
  const headerId = useId();
  const [shown, setShown] = useState(PAGE_SIZE);
  const listRef = useRef<HTMLUListElement>(null);
  const remaining = group.rows.length - shown;
  const showMore = () => {
    setShown(shown + PAGE_SIZE);
    requestAnimationFrame(() => listRef.current?.children[shown]?.querySelector('a')?.focus({ preventScroll: true }));
  };
  return <div data-testid="recheck-group" data-reason={group.reason} className="space-y-1">
    <h3 id={headerId} className="flex items-center gap-1.5 text-label tabular-nums text-[color:var(--color-text-tertiary)]">{MARKS[group.reason]}{t(HEADER_KEYS[group.reason], { count: group.rows.length })}</h3>
    <ul ref={listRef} className="divide-y divide-[color:var(--color-border-soft)] border-y border-[color:var(--color-border-soft)]">
      {group.rows.slice(0, shown).map(row => <li key={row.nodeId ?? row.docSlug}><RecheckRowItem row={row} /></li>)}
    </ul>
    {remaining > 0 ? <Button variant="ghost" size="sm" aria-describedby={headerId} data-testid="recheck-show-more"
      className="atlas-touch-floor atlas-touch-floor-wide" onClick={showMore}>{tDigest('more', { count: Math.min(PAGE_SIZE, remaining) })}</Button> : null}
  </div>;
}

function RecheckRowItem({ row }: { row: RecheckRow }) {
  const reach = useTranslations('changeDigest.reach');
  const t = useTranslations('changeBriefing.recheck');
  const note = useRowNote()(row);
  return <div data-testid="recheck-row" data-reason={row.reason} data-new={row.isNew || undefined} className="flex min-h-12 flex-wrap items-center gap-x-4 gap-y-1 py-2">
    <div className="min-w-0 flex-1">
      <p className="flex min-w-0 items-center gap-2 text-body text-[color:var(--color-text-primary)]">
        <span className="truncate" title={row.name}>{row.name}</span>
        {row.isNew ? <span className={badgeClass({ shape: 'tag', className: 'flex-none border border-[color:var(--color-indigo-accent-a32)] bg-[color:var(--color-indigo-accent-a12)] text-[color:var(--color-indigo-text-soft)]' })}>{t('newSinceCheck')}</span> : null}
      </p>
      {note ? <p className="line-clamp-2 text-label text-[color:var(--color-text-tertiary)] [word-break:keep-all]">{note}</p> : null}
      {row.goneFiles ? <GoneFiles files={row.goneFiles} /> : null}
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

function useRowNote(): (row: RecheckRow) => string | null {
  const t = useTranslations('changeBriefing.recheck');
  return (row) => {
    switch (row.reason) {
      case 'raised':
        return row.note ?? null;
      case 'changed-since-review':
        return row.reviewedBy ? t('changedBy', { name: row.reviewedBy }) : t('changedPlain');
      case 'unverifiable':
        return t('unverifiablePlain');
      case 'area-behind':
        return typeof row.daysBehind === 'number' ? t('areaBehind', { days: row.daysBehind }) : t('areaBehindPlain');
      case 'stale':
      case 'names-gone':
        return null;
    }
  };
}

function GoneFiles({ files }: { files: NonNullable<RecheckRow['goneFiles']> }) {
  const t = useTranslations('changeBriefing.recheck');
  const locale = useLocale();
  const day = (at: string) => new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', day: 'numeric' }).format(new Date(at));
  const more = files.length - GONE_FILES_SHOWN;
  return <ul className="text-label text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere]">
    {files.slice(0, GONE_FILES_SHOWN).map(({ path, deletedAt }) => <li key={path}>
      {deletedAt ? t('namesGone', { path, date: day(deletedAt) }) : t('namesGonePlain', { path })}
    </li>)}
    {more > 0 ? <li>{t('namesGoneMore', { count: more })}</li> : null}
  </ul>;
}
