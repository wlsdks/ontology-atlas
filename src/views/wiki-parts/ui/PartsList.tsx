import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Search } from 'lucide-react';
import { useRouter } from '@tanstack/react-router';
import { useFormatter, useTranslations } from 'use-intl';

import type { AskedMap, RecentChange } from '@/shared/contract/wiki';
import { cn } from '@/shared/lib/cn';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import type { LibrarySearch } from '@/shared/lib/navigation/screen-searches';
import { scrollEdgeMask, useScrollEdges } from '@/shared/lib/overlays/use-scroll-edges';
import { Input } from '@/shared/ui/fields/input';
import { RowList } from '@/shared/ui/controls/row-list';
import { areaRowClass } from '@/shared/ui/surfaces/area';
import { Link } from '@/shared/ui/routing/link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { findInWiki, keyOfPlace, listItems, newestFirst, type WikiPart } from '../model/parts';
import { recentDays } from '../model/recent-days';
import { useFoundReasons } from '../model/use-wiki';
import { Words } from './Words';
import type { WikiWords } from './use-wiki-words';

const ROW =
  'flex h-8 min-w-0 flex-none scroll-my-10 items-center gap-2.5 rounded-card pl-2.5 pr-2 text-left text-body leading-body text-[color:var(--color-text-secondary)] outline-none transition-colors hover:bg-[color:var(--color-overlay-1)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)] aria-[current]:font-[var(--font-weight-emphasis)] aria-[current]:text-[color:var(--color-text-primary)]';

export interface WikiDocuments {
  pages: { slug: string; title: string }[];
  sources: { path: string; name: string }[];
}

interface PartsListProps {
  parts: readonly WikiPart[];
  recent: readonly RecentChange[];
  documents: WikiDocuments;
  root: string | null;
  map: AskedMap | null;
  /** The key of the opened part, `null` on the first screen. */
  opened: string | null;
  nowMs: number;
  words: WikiWords;
}

const NO_ORDER: ReadonlyMap<string, number> = new Map();

/** Every part of the code beside its page, what came last above them, and the written pages and sources below. */
export function PartsList({ parts, recent, documents, root, map, opened, nowMs, words }: PartsListProps) {
  const t = useTranslations('wikiParts.list');
  const [query, setQuery] = useState('');
  const focus = useFocusIntent();
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
  // A commit made while the list is on screen gives its part a day and moves no row.
  const [held, setHeld] = useState<{ root: string | null; order: ReadonlyMap<string, number> } | null>(null);
  if (recent.length > 0 && held?.root !== root) setHeld({ root, order: newestFirst(recent) });
  const order = held?.root === root ? held.order : NO_ORDER;
  const items = useMemo(() => listItems(parts, order, unfolded, opened), [parts, order, unfolded, opened]);
  const days = new Map(recentDays(recent, nowMs).flatMap((day) => day.changes.map(({ part }) => [keyOfPlace(part), words.dayHead(day)])));
  const found = useMemo(() => findInWiki(query, { parts: [...parts], ...documents }), [query, parts, documents]);
  const concepts = useMemo(() => parts.flatMap(({ key, place }) => (place.kind === 'concept' ? [key] : [])), [parts]);
  const { value: reasons, hasFailed } = useFoundReasons(root, map, concepts, query);
  const foundCount = found ? found.parts.length + (reasons?.length ?? 0) + found.pages.length + found.sources.length : 0;
  const isLooking = reasons === undefined && !hasFailed;
  const names = useMemo(() => new Map(parts.map(({ key, name }) => [key, name])), [parts]);
  const isFinding = found !== null;
  const scroller = useRef<HTMLDivElement>(null);
  const edges = useScrollEdges(scroller);
  // The opened row is brought to where it is seen once, not each time the list is read again.
  const router = useRouter();
  useEffect(() => {
    const show = () => scroller.current?.querySelector('[aria-current]')?.scrollIntoView?.({ block: 'nearest' });
    show();
    // The router then puts each scroller back to where it stood before the press.
    const stop = router.subscribe('onRendered', () => {
      stop();
      show();
    });
    return stop;
  }, [opened, isFinding, router]);

  return (
    <>
      <div className="flex-none pb-2 pl-2 pr-3 pt-4">
        <div className="flex h-8 items-center gap-2 rounded-chip border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] px-2.5 transition-colors focus-within:border-[color:var(--color-indigo-focus-ring)]">
          <Search aria-hidden size={ICON_SIZE.sm} className="flex-none text-[color:var(--color-text-quaternary)]" />
          <Input
            data-testid="wiki-find"
            frame="bare"
            type="search"
            className="min-w-0 flex-1"
            aria-label={t('find')}
            placeholder={t('find')}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Escape' || !query || isImeComposing(event)) return;
              event.preventDefault();
              event.stopPropagation();
              setQuery('');
            }}
          />
        </div>
      </div>
      <div ref={scroller} data-testid="wiki-rows" style={scrollEdgeMask(edges)} className="atlas-scroll-quiet min-h-0 flex-1 overflow-y-auto overflow-x-hidden pb-3 pl-2">
        {found ? (
          <>
            <p role="status" data-testid="wiki-found" className={foundCount === 0 || reasons === undefined ? 'px-2.5 pb-1 pt-2 text-body leading-body text-[color:var(--color-text-tertiary)]' : 'sr-only'}>
              {isLooking ? t('finding') : reasons === undefined ? t('findFailed') : t('found', { count: foundCount })}
            </p>
            <FoundRows name={t('parts')} rows={found.parts.map(({ key, name, groupName }) => ({ key, name, detail: groupName, search: { part: key } }))} />
            <FoundRows name={t('reasons')} rows={(reasons ?? []).map(({ part, change }) => ({ key: change.commit, name: change.title, detail: names.get(keyOfPlace(part)) ?? keyOfPlace(part), search: { part: keyOfPlace(part), change: change.commit } }))} />
            <FoundRows name={t('pages')} rows={found.pages.map(({ slug, title }) => ({ key: slug, name: title, detail: '', search: { tab: 'wiki', page: slug } }))} />
            <FoundRows name={t('sources')} rows={found.sources.map(({ path, name }) => ({ key: path, name, detail: '', search: { tab: 'sources', source: path } }))} />
          </>
        ) : (
          <RowList label={t('label')}>
            <li><ListRow search={{ tab: 'parts' }} isOpen={opened === null} testId="wiki-row-recent">{t('recent')}</ListRow></li>
            {items.map((item) =>
              item.kind === 'group' ? <GroupHead key={item.key} name={item.name} count={item.count} />
              : item.kind === 'part' ? <li key={item.key} className={item.isAfterDays ? 'pt-2.5' : undefined}><ListRow ref={focus.target(item.key)} search={{ part: item.key }} isOpen={item.key === opened} testId="wiki-row-part" title={item.part.name} day={days.get(item.key)}>{item.part.name}</ListRow></li>
              : (
                <li key={item.key}>
                  <button
                    type="button"
                    data-row
                    data-testid="wiki-all"
                    className={cn(ROW, areaRowClass(false), 'text-label leading-label text-[color:var(--color-indigo-accent)]')}
                    onClick={() => {
                      setUnfolded(new Set([...unfolded, item.group]));
                      focus.focus(item.next);
                    }}
                  >
                    {t('all', { count: item.count })}
                  </button>
                </li>
              ),
            )}
          </RowList>
        )}
      </div>
      <RowList label={t('pages')} className="flex-none border-t border-[color:var(--color-divider)] py-2 pl-2">
        <li><FootRow name={t('pages')} count={documents.pages.length} search={{ tab: 'wiki' }} testId="wiki-row-pages" /></li>
        <li><FootRow name={t('sources')} count={documents.sources.length} search={{ tab: 'sources' }} testId="wiki-row-sources" /></li>
      </RowList>
    </>
  );
}

function GroupHead({ name, count }: { name: string; count?: number }) {
  const format = useFormatter();
  return (
    <li role="presentation" className="mt-3.5 flex h-8 flex-none items-center justify-between gap-2 pl-2.5 pr-4.5 text-body leading-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
      <h2 title={name} className="min-w-0 truncate">{name}</h2>
      {count === undefined ? null : <span className="flex-none text-label leading-label font-normal tabular-nums text-[color:var(--color-text-tertiary)]">{format.number(count)}</span>}
    </li>
  );
}

function ListRow({ ref, search, isOpen, testId, title, day, children }: { ref?: (element: HTMLElement | null) => void; search: LibrarySearch; isOpen: boolean; testId: string; title?: string; day?: string; children: ReactNode }) {
  return (
    <Link ref={ref} to="/$locale/library/" search={search} data-row data-testid={testId} aria-current={isOpen || undefined} title={title} className={cn(ROW, areaRowClass(isOpen))}>
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {day ? <span data-testid="wiki-row-day" className="flex-none text-label leading-label font-normal tabular-nums text-[color:var(--color-text-tertiary)]">{day}</span> : null}
    </Link>
  );
}

function FootRow({ name, count, search, testId }: { name: string; count: number; search: LibrarySearch; testId: string }) {
  const t = useTranslations('wikiParts.list');
  const format = useFormatter();
  return (
    <Link to="/$locale/library/" search={search} data-row data-testid={testId} className={cn(ROW, areaRowClass(false))}>
      <span className="min-w-0 flex-1 truncate">{name}</span>
      <span className="flex-none text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">{count > 0 ? format.number(count) : t('none')}</span>
    </Link>
  );
}

function FoundRows({ name, rows }: { name: string; rows: readonly { key: string; name: string; detail: string; search: LibrarySearch }[] }) {
  if (rows.length === 0) return null;
  return (
    <RowList label={name}>
      <GroupHead name={name} count={rows.length} />
      {rows.map((row) => (
        <li key={row.key}>
          <Link to="/$locale/library/" search={row.search} data-row data-testid="wiki-found-row" title={row.detail ? `${row.name} · ${row.detail}` : row.name} className={cn(ROW, areaRowClass(false), row.detail && 'h-auto flex-col items-start gap-0 py-1.5')}>
            <span className="line-clamp-2 min-w-0 max-w-full [overflow-wrap:anywhere]"><Words text={row.name} /></span>
            {row.detail ? <span className="min-w-0 max-w-full truncate text-label leading-label text-[color:var(--color-text-tertiary)]">{row.detail}</span> : null}
          </Link>
        </li>
      ))}
    </RowList>
  );
}
