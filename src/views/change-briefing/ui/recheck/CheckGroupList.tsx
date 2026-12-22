import { useId, useRef, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { FileX, TextSearch } from 'lucide-react';
import { OPENED_FROM_REVIEW, docsVaultAddress } from '@/entities/docs-vault';
import { topologyFocusAddress } from '@/entities/project';
import { Button } from '@/shared/ui';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { badgeClass } from '@/shared/ui/badge-class';
import { controlClass } from '@/shared/ui/control-class';
import { Link } from '@/shared/ui/routing/link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import type { RecheckGroup, RecheckReason, RecheckRow } from '../../model/recheck';
import { PAGE_SIZE } from '../digest/DigestGroups';

const ACTION = controlClass({ shape: 'chip', size: 'sm', hoverSurface: 'lift', hoverInk: 'strong', className: 'border-[color:var(--color-border-soft)]' });

const MARKS: Partial<Record<RecheckReason, ReactNode>> = {
  'names-gone': <FileX size={ICON_SIZE.sm} aria-hidden />,
  'area-behind': <TextSearch size={ICON_SIZE.sm} aria-hidden />,
};

const HEADER_KEYS = { 'names-gone': 'namesGoneHeader', 'area-behind': 'areaBehindHeader' } as const;

const GONE_FILES_SHOWN = 3;

/**
 * One of the nightly map check's own groups under Recheck's tiers: each row names its concept,
 * what the check found, and its document and place on the map. A group draws `PAGE_SIZE` rows at a
 * time, so a list of thousands costs what its first page does.
 */
export function CheckGroupList({ group }: { group: RecheckGroup & { reason: 'names-gone' | 'area-behind' } }) {
  const t = useTranslations('changeBriefing.recheck');
  const tDigest = useTranslations('changeDigest');
  const headerId = useId();
  const [shown, setShown] = useState(PAGE_SIZE);
  const listRef = useRef<HTMLUListElement>(null);
  const intent = useFocusIntent();
  const remaining = group.rows.length - shown;
  const showMore = () => {
    setShown(shown + PAGE_SIZE);
    intent.focus(() => listRef.current?.children[shown]?.querySelector('a'), { preventScroll: true });
  };
  return <div data-testid="recheck-group" data-reason={group.reason} className="space-y-1">
    <h3 id={headerId} className="flex items-center gap-1.5 text-label tabular-nums text-[color:var(--color-text-tertiary)]">{MARKS[group.reason]}{t(HEADER_KEYS[group.reason], { count: group.rows.length })}</h3>
    <ul ref={listRef} className="divide-y divide-[color:var(--color-border-soft)] border-y border-[color:var(--color-border-soft)]">
      {group.rows.slice(0, shown).map(row => <li key={row.nodeId ?? row.docSlug}><CheckRow row={row} /></li>)}
    </ul>
    {remaining > 0 ? <Button variant="ghost" size="sm" aria-describedby={headerId} data-testid="recheck-show-more" onClick={showMore}>{tDigest('more', { count: Math.min(PAGE_SIZE, remaining) })}</Button> : null}
  </div>;
}

function CheckRow({ row }: { row: RecheckRow }) {
  const reach = useTranslations('changeDigest.reach');
  const t = useTranslations('changeBriefing.recheck');
  const note = row.reason === 'area-behind' ? (typeof row.daysBehind === 'number' ? t('areaBehind', { days: row.daysBehind }) : t('areaBehindPlain')) : null;
  return <div data-testid="recheck-row" data-reason={row.reason} data-new={row.isNew || undefined} className="flex min-h-12 flex-wrap items-center gap-x-4 gap-y-1 py-2">
    <div className="min-w-0 flex-1">
      <p className="flex min-w-0 items-center gap-2 text-body text-[color:var(--color-text-primary)]">
        <span className="truncate" title={row.name}>{row.name}</span>
        {row.isNew ? <span className={badgeClass({ shape: 'tag', className: 'flex-none border border-[color:var(--color-indigo-accent-a32)] bg-[color:var(--color-indigo-accent-a12)] text-[color:var(--color-indigo-text-soft)]' })}>{t('newSinceCheck')}</span> : null}
      </p>
      {note ? <p className="line-clamp-2 text-label text-[color:var(--color-text-tertiary)] [word-break:keep-all]">{note}</p> : null}
      {row.goneFiles ? <GoneFiles files={row.goneFiles} /> : null}
    </div>
    <div className="flex shrink-0 flex-wrap gap-2">
      {row.docSlug !== null ? <Link {...docsVaultAddress({ slug: row.docSlug, via: OPENED_FROM_REVIEW })} aria-label={reach('openDocumentLabel', { concept: row.name })} className={ACTION}>{reach('openDocument')}</Link> : null}
      {row.nodeId !== null ? <Link {...topologyFocusAddress(row.nodeId)} aria-label={reach('showOnMapLabel', { concept: row.name })} className={ACTION}>{reach('showOnMap')}</Link> : null}
    </div>
  </div>;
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
