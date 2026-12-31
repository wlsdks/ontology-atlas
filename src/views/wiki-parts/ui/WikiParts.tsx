import { useId, useMemo, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { useLocalVaultState } from '@/entities/vault-session';
import { useCodeFolderOffer } from '@/features/project-source-binding';
import { projectSlugs, type CodeRepository } from '@/features/harness-report';
import { useOntologyInsight } from '@/features/vault-ontology';
import type { AskedMap, RecentChange } from '@/shared/contract/wiki';
import { cn } from '@/shared/lib/cn';
import type { LibrarySearch } from '@/shared/lib/navigation/screen-searches';
import { FOLDED_AWAY_WIDE, useFoldedList } from '@/shared/lib/navigation/use-folded-list';
import { useVisibleClock } from '@/shared/lib/render-timing/use-visible-clock';
import { pickTauriSourceDirectory } from '@/shared/lib/vault-folder/native-vault/tauri-project-source';
import { Button, PageHeaderBar } from '@/shared/ui';
import { PageListButton } from '@/shared/ui/layout/page-list-button';
import { Area } from '@/shared/ui/surfaces/area';
import { ReadFailedStage } from '@/shared/ui/status/read-failed-stage';

import { forgetReading } from '../model/kept-reading';
import { useTicketLines } from '../model/from-tickets';
import { useWikiPart } from '../model/use-wiki';
import type { WikiPart } from '../model/parts';
import type { WikiPartsRead } from '../model/use-wiki-parts';
import { PartPage } from './PartPage';
import { PartsList, type WikiDocuments } from './PartsList';
import { RecentPage } from './RecentPage';
import { useWikiWords, type WikiWords } from './use-wiki-words';

/** The days move at midnight. */
const DAY_TICK_MS = 60_000;
const NO_CHANGES: readonly RecentChange[] = [];

/**
 * The Wiki that work writes: the parts of the code, and beside them why each is as it is. What stands here was
 * said in a commit whose lines still stand; nobody writes a page, and a reason leaves with its code.
 */
export function WikiParts({ read, search, documents, isSettled }: {
  read: WikiPartsRead;
  search: LibrarySearch;
  documents: WikiDocuments;
  /** Whether this screen stays; until then the folder's documents may take its place. */
  isSettled: boolean;
}) {
  const title = useTranslations('library.workspace')('title');
  const listId = useId();
  const folded = useFoldedList(true, 'a[data-row]');
  const nowMs = useVisibleClock(DAY_TICK_MS);
  const words = useWikiWords(nowMs);
  const { repository, map, parts, recent } = read;
  const byKey = useMemo(() => new Map(parts.map((part) => [part.key, part])), [parts]);
  const opened = search.part ?? null;
  const part = opened === null ? undefined : byKey.get(opened);
  const changes = recent?.kind === 'read' ? recent.recent : NO_CHANGES;
  const scrollKeyOf = (key: string, change: string) => `wiki:${repository.root ?? ''}:${key}:${change}`;
  const scrollKey = scrollKeyOf(opened ?? '', search.change ?? '');
  // A press for a change shows that change, also where the person had read on from it before.
  const [presses, setPresses] = useState(0);
  const onOpenChange = (key: string, commit: string) => {
    forgetReading(scrollKeyOf(key, commit));
    setPresses(presses + 1);
  };
  const trouble = troubleOf(read);
  return (
    <main id="main" tabIndex={-1} data-testid="wiki-parts" data-may-give-way={isSettled ? undefined : true} className="topology-ui-scale flex min-h-0 w-full flex-1 flex-col bg-[color:var(--color-canvas)] text-[color:var(--color-text-primary)] outline-none">
      <PageHeaderBar title={title} titleAs="p" foldsAt="wide" list={<PageListButton list={folded} name="parts" count={parts.length} controls={listId} foldsAt="wide" />} />
      <div className="flex min-h-0 flex-1">
        <nav id={listId} aria-label={title} data-testid="wiki-list" onClickCapture={folded.onClickCapture} className={cn('flex w-[var(--docs-list-width)] flex-none flex-col @max-wide/page:w-full', !folded.isShown && FOLDED_AWAY_WIDE)}>
          <PartsList parts={parts} documents={documents} root={trouble ? null : repository.root} map={map} opened={opened} onOpenChange={onOpenChange} />
        </nav>
        {trouble ? <Plain isAway={folded.isShown}><Trouble trouble={trouble} repository={repository} /></Plain>
          : opened !== null && repository.root !== null && part ? (
            <OpenedPart key={`${scrollKey} ${presses}`} part={part} root={repository.root} map={map} attempt={repository.attempt} change={search.change} scrollKey={scrollKey} isAway={folded.isShown} words={words} />
          ) : opened === null && (recent?.kind === 'read' || (recent === undefined && repository.root !== null)) ? (
            <RecentPage recent={recent && changes} isCut={recent?.isCut ?? false} parts={byKey} nowMs={nowMs} scrollKey={scrollKey} isAway={folded.isShown} onOpenChange={onOpenChange} words={words} />
          ) : <Plain isAway={folded.isShown}><Reading /></Plain>}
      </div>
    </main>
  );
}

function OpenedPart({ part, root, map, attempt, change, scrollKey, isAway, words }: { part: WikiPart; root: string; map: AskedMap | null; attempt: number; change: string | undefined; scrollKey: string; isAway: boolean; words: WikiWords }) {
  const { value, hasFailed } = useWikiPart(root, map, part.place, attempt);
  const tickets = useTicketLines(root, map, part.place);
  return <PartPage part={part} read={value?.kind === 'read' ? value : undefined} hasFailed={value ? value.kind === 'unread' : hasFailed} tickets={tickets} openedAt={change} scrollKey={scrollKey} isAway={isAway} words={words} />;
}

function Plain({ isAway, children }: { isAway: boolean; children: ReactNode }) {
  return <Area left="foldWide" right="sheet" data-testid="wiki-page" className={cn('atlas-scroll-quiet flex-1 overflow-y-auto', isAway && FOLDED_AWAY_WIDE)}>{children}</Area>;
}

function Reading() {
  return <p role="status" data-testid="wiki-reading" className="route-loading-in px-10 pt-7 text-body leading-body text-[color:var(--color-text-tertiary)]">{useTranslations('wikiParts.part')('reading')}</p>;
}

type TroubleKind = 'folder-gone' | 'not-granted' | 'no-repository' | 'no-commit' | 'unreadable' | 'bare';

function troubleOf({ repository, recent, hasFailed, isBare }: WikiPartsRead): TroubleKind | null {
  if (repository.goneProject !== null) return 'folder-gone';
  if (recent?.kind === 'unread') return recent.why;
  if (hasFailed) return 'unreadable';
  return isBare ? 'bare' : null;
}

/** Why there is no page to show, in one sentence, and the way out where there is one. */
function Trouble({ trouble, repository }: { trouble: TroubleKind; repository: CodeRepository }) {
  const t = useTranslations('wikiParts');
  const pickerTitle = useTranslations('codeFolder')('pickerTitle');
  const allow = () => void pickTauriSourceDirectory(pickerTitle).then((picked) => picked && repository.readAgain());
  switch (trouble) {
    case 'folder-gone':
      return <Stage why={trouble} title={t('failed.title')} body={t('failed.gone', { project: repository.goneProject ?? '' })} />;
    case 'not-granted':
      return <Stage why={trouble} title={t('empty.access')} body={t('empty.accessBody')} action={<Button variant="outline" onClick={allow}>{pickerTitle}</Button>} />;
    case 'no-repository':
      return <Stage why={trouble} title={t('empty.git')} body={t('empty.gitBody')} action={<ConnectCode onConnected={repository.readAgain} />} />;
    case 'no-commit':
      return <Stage why={trouble} title={t('empty.commit')} body={t('empty.commitBody')} />;
    case 'bare':
      return <Stage why={trouble} title={t('empty.code')} body={t('empty.codeBody')} />;
    case 'unreadable':
      return <ReadFailedStage data-testid="wiki-trouble" data-why={trouble} title={t('failed.title')} body={t('failed.body')} action={{ label: t('failed.again'), onClick: repository.readAgain }} />;
  }
}

function Stage({ why, title, body, action }: { why: TroubleKind; title: string; body: string; action?: ReactNode }) {
  return (
    <section role="status" data-testid="wiki-trouble" data-why={why} className="motion-swap-in m-auto flex max-w-[460px] flex-col items-center px-6 pb-16 text-center">
      <h1 className="text-balance break-keep text-display leading-display font-[var(--font-weight-strong)]">{title}</h1>
      <p className="mt-2 text-balance break-keep text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">{body}</p>
      {action ? <div className="mt-5.5 empty:hidden">{action}</div> : null}
    </section>
  );
}

const NO_NODES: NonNullable<ReturnType<typeof useOntologyInsight>['insight']>['nodes'] = [];

/** Connects the project's code folder, as every screen without code does. A folder without a project has nothing to connect. */
function ConnectCode({ onConnected }: { onConnected: () => void }) {
  const { handle, manifest } = useLocalVaultState('handle', 'manifest');
  const { insight } = useOntologyInsight();
  const docs = useMemo(() => manifest?.docs ?? [], [manifest]);
  const slugs = useMemo(() => projectSlugs(docs), [docs]);
  const { offer } = useCodeFolderOffer({ size: 'md', vaultHandle: handle, projectSlugs: slugs, docs, nodes: insight?.nodes ?? NO_NODES, onConnected });
  return offer ? <>{offer.action}{offer.trouble}</> : null;
}
