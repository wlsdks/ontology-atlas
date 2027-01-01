import { useTranslations } from 'use-intl';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { LibraryPage, searchOfOpened, type LibraryGoTo } from '@/views/library';
import { useWikiParts, WikiParts } from '@/views/wiki-parts';
import { useLocalVaultState } from '@/entities/vault-session';
import { countWikiPages, isListedWikiPage } from '@/entities/docs-vault';
import { useLocation, useNavigate } from '@tanstack/react-router';
import { useKeepsOwnTalk } from '@/shared/lib/agent-chat/own-talk';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { readArrivalMemory, writeArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import type { LibrarySearch } from '@/shared/lib/navigation/screen-searches';
import { useReplaceSearch } from '@/shared/lib/navigation/use-replace-search';
import {
  firstLibraryIndexSegment,
  useLibraryIndexSegment,
  writeLibraryIndexSegment,
} from '@/shared/lib/preferences/library-preferences';
import { selectOpenVaultHandle } from '@/shared/lib/vault-folder/select-open-vault-handle';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { CONNECT_STAGE_LINK_CLASS, PageHeaderBar } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';

import { fadeIn, prefersReducedMotion, type LibraryTab } from './panel-arrival';
import styles from './library-workspace.module.css';

/** What an address asks for: the reasons behind the code, the written pages and sources, or neither, as the rail's. */
function placeOf({ tab, part, page, source, view }: LibrarySearch): 'parts' | 'documents' | null {
  if (tab === 'parts' || part) return 'parts';
  return tab || page || source || view ? 'documents' : null;
}

interface Arrival {
  root: string | null;
  /** What this folder had open last, until the address names a place. */
  last: Pick<LibrarySearch, 'part' | 'change'> | 'documents' | null;
  /** The place a bare address opens, once it is known. */
  opensOn: 'parts' | 'documents' | null;
}

const NO_FILES: never[] = [];

/**
 * Whether the address on show was opened in another folder, whose part it then names. Known by its place in
 * the history, outside the screen: a change of folder draws the screen anew.
 */
function useIsOfOtherFolder(root: string | null): boolean {
  const entry = useLocation({ select: ({ state }) => `wiki:opened-in:${state.__TSR_key ?? ''}` });
  const openedIn = readArrivalMemory<string>(entry);
  useEffect(() => {
    if (root !== null && openedIn === undefined) writeArrivalMemory(entry, root);
  }, [entry, root, openedIn]);
  return root !== null && openedIn !== undefined && openedIn !== root;
}

/** The Wiki: the reasons behind the code of the open folder, and behind them its written pages and its sources. */
export function LibraryWorkspace({ search }: { search: LibrarySearch }) {
  const { handle, manifest, partialTotal, status } = useLocalVaultState('handle', 'manifest', 'partialTotal', 'status');
  const isWhole = status === 'loaded' && manifest !== null && partialTotal === 0;
  const root = handle ? (getTauriVaultRootPath(handle) ?? null) : null;
  const [last, keepLast] = useArrivalMemory<Pick<LibrarySearch, 'part' | 'change'> | 'documents' | null>(root && `wiki:last:${root}`, null);
  const named = placeOf(search);
  const isOfOther = useIsOfOtherFolder(root) && named === 'parts';
  const asked = isOfOther ? null : named;
  // What a bare address opens is settled as the person arrives: Back to one returns to the first screen, not to the part just left.
  const [arrival, setArrival] = useState<Arrival>({ root, last, opensOn: null });
  if (arrival.root !== root) setArrival({ root, last, opensOn: null });
  else if (asked !== null && arrival.last !== null && arrival.last !== 'documents') setArrival({ ...arrival, last: null });
  const read = useWikiParts(root !== null && asked !== 'documents');
  const documents = useMemo(() => ({
    pages: (manifest?.docs ?? NO_FILES).filter(isListedWikiPage).map(({ slug, title }) => ({ slug, title })),
    sources: (manifest?.sources ?? NO_FILES).map(({ path, name }) => ({ path, name })),
  }), [manifest]);
  const hasDocuments = documents.pages.length + documents.sources.length > 0;
  // Without Git there is no reason to read and there are files to add; where Git has nothing to tell, a folder's own pages or sources come first.
  const hasNoGit = read.recent?.kind === 'unread' && read.recent.why === 'no-repository';
  const saysNothing = read.recent?.kind === 'unread' || read.hasFailed || read.isBare || read.repository.goneProject !== null;
  const isKnown = manifest !== null && (arrival.last === 'documents' || read.recent !== undefined || read.hasFailed || read.repository.goneProject !== null);
  const opensOn = arrival.opensOn ?? (arrival.last === 'documents' || hasNoGit || (saysNothing && hasDocuments) ? 'documents' : 'parts');
  // A commit made meanwhile, or a read that fails later, changes no screen under the person.
  if (arrival.root === root && root !== null && asked === null && arrival.opensOn === null && isKnown) setArrival({ ...arrival, opensOn });
  const place = root === null ? 'documents' : (asked ?? opensOn);
  const { part, change } = search;
  const replaceSearch = useReplaceSearch<LibrarySearch>();
  const back = asked === null && place === 'parts' && arrival.last !== 'documents' ? arrival.last : null;
  // The part has left the folder: its first screen has what there is.
  const isGone = asked === 'parts' && part !== undefined && isWhole && read.recent !== undefined && read.parts.length > 0 && !read.parts.some(({ key }) => key === part);
  useEffect(() => {
    if (isGone || isOfOther) void replaceSearch(({ tab: _tab, part: _part, change: _change, ...rest }) => rest);
    else if (asked === 'documents') keepLast('documents');
    else if (asked === 'parts') keepLast({ part, change });
    // The rail names no place, so the address takes the one that was open.
    else if (back?.part) void replaceSearch((previous) => ({ ...previous, ...back }));
    else if (place === 'parts') keepLast(null);
  }, [isGone, isOfOther, asked, part, change, back, place, keepLast, replaceSearch]);

  if (place === 'parts') return <WikiParts read={read} search={isOfOther ? back ?? {} : back ? { ...search, ...back } : search} documents={documents} isSettled={asked !== null || arrival.opensOn !== null} />;
  return <Documents search={search} canGoBack={root !== null} />;
}

/** The written pages and the sources of the open folder. */
function Documents({ search, canGoBack }: { search: LibrarySearch; canGoBack: boolean }) {
  useKeepsOwnTalk(true);
  const t = useTranslations('library');
  const navigate = useNavigate({ from: '/$locale' });
  const replaceSearch = useReplaceSearch<LibrarySearch>();
  const vault = useLocalVaultState('handle', 'manifest', 'partialTotal', 'status');
  const wikiCount = useMemo(() => countWikiPages(vault.manifest?.docs ?? []), [vault.manifest?.docs]);
  const preferredSegment = useLibraryIndexSegment();
  const requested = search.tab;
  // `?tab=rounds`, `?tab=ontology` and `?tab=collections` are answered by the route before this renders.
  const sourceCount = vault.manifest?.sources?.length ?? 0;
  const tab: LibraryTab = requested === 'sources' || requested === 'wiki'
    ? requested
    : preferredSegment ?? firstLibraryIndexSegment({ sources: sourceCount, wikiPages: wikiCount });
  // The first place is chosen once, from the folder as first read with something in it: a compile writing page 1 must not move the person.
  const folderRead = vault.status === 'loaded' && vault.manifest !== null && vault.partialTotal === 0 && sourceCount + wikiCount > 0;
  useEffect(() => {
    if (folderRead && preferredSegment === null) writeLibraryIndexSegment(firstLibraryIndexSegment({ sources: sourceCount, wikiPages: wikiCount }));
  }, [folderRead, preferredSegment, sourceCount, wikiCount]);
  // A link names its place in the address alone, and the rail, which names none, comes back to it.
  useEffect(() => {
    if (requested === 'sources' || requested === 'wiki') writeLibraryIndexSegment(requested);
  }, [requested]);
  const handle = selectOpenVaultHandle(vault.status, vault.handle);
  const [toolsHost, setToolsHost] = useState<HTMLDivElement | null>(null);
  const [countHost, setCountHost] = useState<HTMLSpanElement | null>(null);
  const [placesHost, setPlacesHost] = useState<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const resourceCount = sourceCount + wikiCount;
  const previousResources = useRef({ handle, count: resourceCount });
  useLayoutEffect(() => {
    const previous = previousResources.current;
    previousResources.current = { handle, count: resourceCount };
    if (previous.handle !== handle || previous.count !== 0 || resourceCount === 0 || prefersReducedMotion()) return;
    const panel = panelRef.current;
    if (panel) fadeIn(panel, '--motion-base');
  }, [handle, resourceCount]);

  const goTo = useCallback<LibraryGoTo>(({ place, opened }, { replace }) => {
    writeLibraryIndexSegment(place);
    const searchWith = <Search extends object>(previous: Search) => ({ ...previous, tab: place, ...searchOfOpened(opened) });
    if (replace) return replaceSearch(searchWith);
    return navigate({ to: '/$locale/library/', search: searchWith, hash: true, resetScroll: false });
  }, [navigate, replaceSearch]);

  return (
    <div data-testid="library-workspace" className="flex min-h-0 w-full flex-1 flex-col overflow-hidden">
      <div className="topology-ui-scale shrink-0">
        <PageHeaderBar
          title={t('workspace.title')}
          titleAs="p"
          door={canGoBack ? <BackToParts /> : undefined}
          meta={vault.manifest ? (
            <span ref={setCountHost} data-testid="library-wiki-count" className="text-label tabular-nums text-[color:var(--color-text-tertiary)]" />
          ) : null}
          actions={(
            <>
              {/* The places stand here only while the index is folded. */}
              <div ref={setPlacesHost} data-testid="library-strip-places" className="mr-2 flex flex-none items-center gap-3 empty:hidden" />
              <div ref={setToolsHost} data-testid="library-strip-tools" className="flex min-w-0 items-center" />
            </>
          )}
        />
      </div>
      <div
        ref={panelRef}
        data-testid="library-workspace-panel"
        className={`flex min-h-0 flex-1 ${styles.panel}`}
      >
        <LibraryPage segment={tab} search={search} goTo={goTo} countHost={countHost} toolsHost={toolsHost} placesHost={placesHost} />
      </div>
    </div>
  );
}

function BackToParts() {
  const t = useTranslations('wikiParts.list');
  return <Link to="/$locale/library/" search={{ tab: 'parts' }} data-testid="wiki-back-to-parts" className={CONNECT_STAGE_LINK_CLASS}>{t('back')}</Link>;
}
