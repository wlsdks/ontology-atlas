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
import { PageHeaderBar, TabBar } from '@/shared/ui';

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
  // The tab already shown takes its own press back to its home, so an open page needs no close control.
  const showLibraryHomeRef = useRef<(() => void) | null>(null);

  return (
    <div data-testid="library-workspace" className="flex min-h-0 w-full flex-1 flex-col overflow-hidden">
      <div className="topology-ui-scale shrink-0">
        <PageHeaderBar
          frame="page"
          title={t('workspace.title')}
          titleAs="p"
          titleClassName="max-md:sr-only"
          tabs={
            // Sources is a place inside the Wiki, not a tab of its own: the one tab names the Wiki for both.
            <TabBar
              variant="segmented"
              ariaLabel={t('workspace.aria')}
              activeKey="wiki"
              onSelect={() => selectTab('wiki')}
              onReselect={() => {
                // From Sources the press only changes place, so an open source passage stays open.
                if (tab === 'sources') selectTab('wiki');
                else showLibraryHomeRef.current?.();
              }}
              idPrefix="library-workspace"
              testId="library-workspace-tabs"
              items={[
                {
                  key: 'wiki',
                  label: t('workspace.wiki'),
                  count: vault.manifest ? format.number(wikiCount) : undefined,
                  countTitle: t('workspace.wikiCount'),
                  testId: 'library-workspace-wiki',
                },
              ]}
            />
          }
          actions={<div ref={setToolsHost} data-testid="library-strip-tools" className="flex items-center gap-1" />}
        />
      </div>
      <div
        id="library-workspace-tabpanel-wiki"
        role="tabpanel"
        aria-labelledby="library-workspace-tab-wiki"
        ref={panelRef}
        data-testid="library-workspace-panel"
        className={`flex min-h-0 flex-1 ${styles.panel}`}
      >
        <LibraryPage segment={tab} onSegmentChange={selectTab} toolsHost={toolsHost} showHomeRef={showLibraryHomeRef} />
      </div>
    </div>
  );
}
