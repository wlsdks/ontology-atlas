import { useTranslations } from 'use-intl';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { LibraryPage, searchOfOpened, type LibraryGoTo } from '@/views/library';
import { useLocalVaultState } from '@/entities/vault-session';
import { countWikiPages } from '@/entities/docs-vault';
import { useNavigate } from '@tanstack/react-router';
import type { LibrarySearch } from '@/shared/lib/navigation/screen-searches';
import { useReplaceSearch } from '@/shared/lib/navigation/use-replace-search';
import {
  firstLibraryIndexSegment,
  useLibraryIndexSegment,
  writeLibraryIndexSegment,
} from '@/shared/lib/preferences/library-preferences';
import { selectOpenVaultHandle } from '@/shared/lib/vault-folder/select-open-vault-handle';
import { PageHeaderBar } from '@/shared/ui';

import { fadeIn, prefersReducedMotion, type LibraryTab } from './panel-arrival';
import styles from './library-workspace.module.css';

export function LibraryWorkspace({ search }: { search: LibrarySearch }) {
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
          frame="page"
          title={t('workspace.title')}
          titleAs="p"
          meta={vault.manifest ? (
            <span ref={setCountHost} data-testid="library-wiki-count" title={t('workspace.wikiCount')} className="text-label tabular-nums text-[color:var(--color-text-tertiary)]" />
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
