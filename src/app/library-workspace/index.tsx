import { useFormatter, useTranslations } from 'use-intl';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { LibraryPage } from '@/views/library';
import { useLocalVaultState } from '@/entities/vault-session';
import { selectWikiPages } from '@/entities/docs-vault';
import { useNavigate } from '@tanstack/react-router';
import type { LibrarySearch } from '@/shared/lib/navigation/screen-searches';
import {
  firstLibraryIndexSegment,
  useLibraryIndexSegment,
  writeLibraryIndexSegment,
} from '@/shared/lib/preferences/library-preferences';
import { selectOpenVaultHandle } from '@/shared/lib/vault-folder/select-open-vault-handle';
import { PageHeaderBar } from '@/shared/ui';

import { fadeIn, prefersReducedMotion, tabSwitchFade, type LibraryTab } from './panel-arrival';
import styles from './library-workspace.module.css';

export function LibraryWorkspace({ search }: { search: LibrarySearch }) {
  const t = useTranslations('library');
  const format = useFormatter();
  const navigate = useNavigate({ from: '/$locale' });
  const vault = useLocalVaultState('handle', 'manifest', 'partialTotal', 'status');
  const wikiCount = useMemo(() => selectWikiPages(vault.manifest?.docs ?? []).length, [vault.manifest?.docs]);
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
  const [placesHost, setPlacesHost] = useState<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const previousTab = useRef(tab);
  const resourceCount = sourceCount + wikiCount;
  const previousResources = useRef({ handle, count: resourceCount });
  useLayoutEffect(() => {
    const previous = previousResources.current;
    previousResources.current = { handle, count: resourceCount };
    if (previous.handle !== handle || previous.count !== 0 || resourceCount === 0 || prefersReducedMotion()) return;
    const panel = panelRef.current;
    if (panel) fadeIn(panel, '--motion-base');
  }, [handle, resourceCount]);
  useLayoutEffect(() => {
    const from = previousTab.current;
    previousTab.current = tab;
    const panel = panelRef.current;
    const token = panel ? tabSwitchFade(from, tab, prefersReducedMotion()) : null;
    if (panel && token) fadeIn(panel, token);
  }, [tab]);

  const selectTab = useCallback((next: LibraryTab) => {
    if (next === tab) return;
    writeLibraryIndexSegment(next);
    void navigate({ to: '/$locale/library/', search: { ...search, tab: next }, hash: true, resetScroll: false });
  }, [navigate, search, tab]);

  return (
    <div data-testid="library-workspace" className="flex min-h-0 w-full flex-1 flex-col overflow-hidden">
      <div className="topology-ui-scale shrink-0">
        <PageHeaderBar
          frame="page"
          title={t('workspace.title')}
          titleAs="p"
          // The places stand here only while the index is folded, so the title keeps its seat at every width.
          titleClassName="max-sm:not-sr-only"
          meta={vault.manifest ? (
            <span data-testid="library-wiki-count" title={t('workspace.wikiCount')} className="text-label tabular-nums text-[color:var(--color-text-tertiary)]">
              {format.number(wikiCount)}
            </span>
          ) : null}
          tabs={<div ref={setPlacesHost} data-testid="library-strip-places" className="flex items-center gap-3 empty:hidden" />}
          actions={<div ref={setToolsHost} data-testid="library-strip-tools" className="flex items-center gap-1" />}
        />
      </div>
      <div
        ref={panelRef}
        data-testid="library-workspace-panel"
        className={`flex min-h-0 flex-1 ${styles.panel}`}
      >
        <LibraryPage segment={tab} onSegmentChange={selectTab} toolsHost={toolsHost} placesHost={placesHost} />
      </div>
    </div>
  );
}
