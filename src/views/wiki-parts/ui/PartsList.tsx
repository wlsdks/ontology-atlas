import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Clock, FileText, Search, type LucideIcon } from 'lucide-react';
import { useRouter } from '@tanstack/react-router';
import { useFormatter, useTranslations } from 'use-intl';

import { useVaultSessionIdentityScope } from '@/entities/vault-session';
import type { AskedMap } from '@/shared/contract/wiki';
import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import type { LibrarySearch } from '@/shared/lib/navigation/screen-searches';
import { scrollEdgeMask, useScrollEdges } from '@/shared/lib/overlays/use-scroll-edges';
import { Input } from '@/shared/ui/fields/input';
import { RowList } from '@/shared/ui/controls/row-list';
import { areaRowClass } from '@/shared/ui/surfaces/area';
import { Link } from '@/shared/ui/routing/link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { findInWiki, holdersOf, keyOfPlace, rowsOf, treeOf, type WikiPart } from '../model/parts';
import { useFoundReasons } from '../model/use-wiki';
import { PartsTreeRow } from './PartsTree';
import { MARK_PLACE, WIKI_ROW } from './wiki-row';
import { Words } from './Words';

export interface WikiDocuments {
  pages: { slug: string; title: string }[];
  sources: { path: string; name: string }[];
}

interface PartsListProps {
  parts: readonly WikiPart[];
  documents: WikiDocuments;
  root: string | null;
  map: AskedMap | null;
  /** The key of the opened part, `null` on the first screen. */
  opened: string | null;
  /** Before a press opens a change in its part. */
  onOpenChange: (part: string, commit: string) => void;
}

const NONE_TURNED: ReadonlyMap<string, boolean> = new Map();

/** The parts of the code as folders that fold, with what changed last above them, and the written pages and sources below. */
const FOUND_NOTE = 'px-2.5 pb-1 pt-2 text-body leading-body text-[color:var(--color-text-tertiary)]';

export function PartsList({ parts, documents, root, map, opened, onOpenChange }: PartsListProps) {
  const t = useTranslations('wikiParts.list');
  // By the open folder, which is known before its code is.
  const [query, setQuery] = useArrivalMemory(`${useVaultSessionIdentityScope()}:wiki:find`, '');
  const tree = useMemo(() => treeOf(parts), [parts]);
  const holders = useMemo(() => holdersOf(tree, opened), [tree, opened]);
  const [turned, setTurned] = useArrivalMemory<ReadonlyMap<string, boolean>>(root && `wiki:turned:${root}`, NONE_TURNED);
  const rows = useMemo(() => rowsOf(tree, turned, parts.length), [tree, turned, parts.length]);
  // A part that opens unfolds what holds it, once: the person may fold it again.
  const shownFor = useRef<string | null>(null);
  useLayoutEffect(() => {
    // What was turned is kept by the folder, so nothing is turned before the folder is known.
    if (root === null || shownFor.current === opened || (opened !== null && tree.length === 0)) return;
    shownFor.current = opened;
    if (holders.length > 0) setTurned(new Map([...turned, ...holders.map((key) => [key, true] as const)]));
  }, [root, opened, tree, holders, turned, setTurned]);
  const found = useMemo(() => findInWiki(query, { parts: [...parts], ...documents }), [query, parts, documents]);
  const concepts = useMemo(() => parts.flatMap(({ key, place }) => (place.kind === 'concept' ? [key] : [])), [parts]);
  const { reasons, isLooking } = useFoundReasons(root, map, concepts, query);
  const foundCount = found ? found.parts.length + (reasons?.length ?? 0) + found.pages.length + found.sources.length : 0;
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
      {found ? null : <div className="flex-none pl-2"><PlaceRow name={t('recent')} Icon={Clock} search={{ tab: 'parts' }} isOpen={opened === null} testId="wiki-row-recent" /></div>}
      <div ref={scroller} data-testid="wiki-rows" style={scrollEdgeMask(edges)} className="atlas-scroll-quiet min-h-0 flex-1 overflow-y-auto overflow-x-hidden pb-3 pl-2">
        {found ? (
          <>
            <p role="status" data-testid="wiki-found" className={foundCount === 0 || reasons === undefined ? FOUND_NOTE : 'sr-only'}>
              {isLooking ? t('finding') : reasons === undefined ? t('findFailed') : t('found', { count: foundCount })}
            </p>
            <FoundRows name={t('parts')} rows={found.parts.map(({ key, name, groupName }) => ({ key, name, detail: groupName, search: { part: key } }))} />
            <FoundRows name={t('reasons')} rows={(reasons ?? []).map(({ part, change }) => ({ key: change.commit, name: change.title, detail: names.get(keyOfPlace(part)) ?? keyOfPlace(part), search: { part: keyOfPlace(part), change: change.commit }, onOpen: () => onOpenChange(keyOfPlace(part), change.commit) }))} />
            {isLooking && reasons !== undefined && foundCount > 0 ? <p aria-hidden data-testid="wiki-finding-more" className={FOUND_NOTE}>{t('finding')}</p> : null}
            <FoundRows name={t('pages')} rows={found.pages.map(({ slug, title }) => ({ key: slug, name: title, detail: '', search: { tab: 'wiki', page: slug } }))} />
            <FoundRows name={t('sources')} rows={found.sources.map(({ path, name }) => ({ key: path, name, detail: '', search: { tab: 'sources', source: path } }))} />
          </>
        ) : (
          <RowList label={t('label')} className="pt-3">
            {rows.map((row) => {
              const { key } = row.node;
              return (
                <li key={key}>
                  <PartsTreeRow row={row} isOpen={key === opened} holdsOpen={!row.isUnfolded && holders.includes(key)} onTurn={() => setTurned(new Map([...turned, [key, !row.isUnfolded]]))} />
                </li>
              );
            })}
          </RowList>
        )}
      </div>
      <div className="flex-none py-2 pl-2">
        <PlaceRow name={t('documents')} Icon={FileText} search={{ tab: documents.pages.length === 0 && documents.sources.length > 0 ? 'sources' : 'wiki' }} count={documents.pages.length + documents.sources.length} testId="wiki-row-pages" />
      </div>
    </>
  );
}

/** A row that leads to a place and holds no part. */
function PlaceRow({ name, Icon, search, isOpen = false, count = 0, testId }: { name: string; Icon: LucideIcon; search: LibrarySearch; isOpen?: boolean; count?: number; testId: string }) {
  const format = useFormatter();
  return (
    <Link to="/$locale/library/" search={search} data-row data-testid={testId} aria-current={isOpen || undefined} className={cn(WIKI_ROW, areaRowClass(isOpen), 'pl-8')}>
      <span aria-hidden className={MARK_PLACE}><Icon size={ICON_SIZE.sm} /></span>
      <span className="min-w-0 flex-1 truncate">{name}</span>
      {count > 0 ? <span className="flex-none text-label leading-label font-normal tabular-nums">{format.number(count)}</span> : null}
    </Link>
  );
}

function GroupHead({ name, count }: { name: string; count: number }) {
  const format = useFormatter();
  return (
    <li role="presentation" className="mt-3.5 flex h-8 flex-none items-center justify-between gap-2 pl-2.5 pr-4.5 text-body leading-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
      <h2 title={name} className="min-w-0 truncate">{name}</h2>
      <span className="flex-none text-label leading-label font-normal tabular-nums text-[color:var(--color-text-tertiary)]">{format.number(count)}</span>
    </li>
  );
}

function FoundRows({ name, rows }: { name: string; rows: readonly { key: string; name: string; detail: string; search: LibrarySearch; onOpen?: () => void }[] }) {
  if (rows.length === 0) return null;
  return (
    <RowList label={name}>
      <GroupHead name={name} count={rows.length} />
      {rows.map((row) => (
        <li key={row.key}>
          <Link to="/$locale/library/" search={row.search} onClick={row.onOpen} data-row data-testid="wiki-found-row" title={row.detail ? `${row.name} · ${row.detail}` : row.name} className={cn(WIKI_ROW, areaRowClass(false), 'pl-2.5 text-[color:var(--color-text-secondary)]', row.detail && 'h-auto flex-col items-start gap-0 py-1.5')}>
            <span className="line-clamp-2 min-w-0 max-w-full [overflow-wrap:anywhere]"><Words text={row.name} /></span>
            {row.detail ? <span className="min-w-0 max-w-full truncate text-label leading-label text-[color:var(--color-text-tertiary)]">{row.detail}</span> : null}
          </Link>
        </li>
      ))}
    </RowList>
  );
}
