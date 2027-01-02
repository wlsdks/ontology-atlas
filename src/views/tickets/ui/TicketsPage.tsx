import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { GitBranch } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { agentProductMark, agentProductName } from '@/entities/agent-usage';
import { useAskedMap, useLocalVaultState } from '@/entities/vault-session';
import { useCodeRepository, type CodeRepository } from '@/features/harness-report';
import type { RowRead, TicketRow, TicketsUnread } from '@/shared/contract/tickets';
import type { TaskAsk } from '@/shared/contract/task-asks';
import { cn } from '@/shared/lib/cn';
import { focusWithoutTooltip } from '@/shared/lib/focus-intent/focus-without-tooltip';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import type { TicketsSearch } from '@/shared/lib/navigation/screen-searches';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { FOLDED_AWAY_WIDE, useFoldedList } from '@/shared/lib/navigation/use-folded-list';
import { usePageFolds } from '@/shared/lib/navigation/use-page-folds';
import { useReplaceSearch } from '@/shared/lib/navigation/use-replace-search';
import { useVisibleClock } from '@/shared/lib/render-timing/use-visible-clock';
import type { TicketSearch } from '@/shared/lib/tickets/use-ticket-search';
import { useTicketsOfConcept } from '@/shared/lib/tickets/use-tickets-of-concept';
import { useOpenTicket, useTickets } from '@/shared/lib/tickets/use-tickets';
import { useWorkWithoutTicket } from '@/shared/lib/tickets/use-work-without-ticket';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { pickTauriSourceDirectory } from '@/shared/lib/vault-folder/native-vault/tauri-project-source';
import { PageHeaderBar, TabBar, WaitStage } from '@/shared/ui';
import { PageListButton, type PageListName } from '@/shared/ui/layout/page-list-button';
import { MakerMark } from '@/shared/ui/marks/service-marks/vendor-mark';
import { ReadFailedStage, type ReadFailedAction } from '@/shared/ui/status/read-failed-stage';
import { Area } from '@/shared/ui/surfaces/area';
import { PAGE_FRAME, PAGE_FRAME_FORM, PAGE_STAGE_FILL, PAGE_WAIT_LIFT } from '@/shared/ui/tokens/page-frame';
import { useTaskAsks } from '@/widgets/work-monitor';

import { tabNamed, type PageTab } from '../model/page-tab';
import type { OpenedAddress } from '../model/relations/opened-relation';
import { questionOf } from '../model/task-asks';
import { isWorkedOn } from '@/shared/lib/tickets/ticket-standing';
import { firstTicketOf, numberOfRead, ticketGroups } from '../model/ticket-groups';
import { isShownRepository, useShownRepository } from '../model/shown-repository';
import type { TicketsRead } from '../model/use-is-there';
import { NOTHING_CHOSEN, useStepSearch, useStepToMap } from '../model/use-step-search';
import { FirstScreen } from './beside/FirstScreen';
import { NewTicket, type BranchOfNew } from './beside/NewTicket';
import { WithoutTicket } from './beside/WithoutTicket';
import { TicketsSide } from './list/TicketsSide';
import { BelowTicket } from './opened/BelowTicket';
import { OpenedTicket } from './opened/OpenedTicket';
import { OpenedHead } from './opened/OpenedHead';
import { NotTaken } from './opened/StubAlone';
import { Unreadable } from './opened/Unreadable';
import { focusOfRelations, Relations } from './relations/Relations';
import { useTicketWords, type TicketWords } from './use-ticket-words';

/** How often the ages move while the page is open. */
const AGE_TICK_MS = 30_000;
/** The list at its narrowest: the page's name and the folder's stand before it ends. */
const NAMES_END_PX = 400;
const LIST_WIDTH = 'w-100 @min-[1540px]/page:w-110 @min-[1840px]/page:w-120';
const HEAD_START = 'left-105 @wide/page:left-110 @min-[1540px]/page:left-120 @min-[1840px]/page:left-130';

type MapAsked = ReturnType<typeof useAskedMap>;

/** Tickets: every piece of work an agent wrote down, and beside the list the one that is opened. */
export function TicketsPage({ search }: { search: TicketsSearch }) {
  const t = useTranslations('tickets');
  const repository = useCodeRepository();
  const map = useAskedMap();
  const { value: list, hasFailed } = useTickets(repository.root, map, repository.attempt);

  if (repository.goneProject !== null) return <Stage><Unread body={t('unread.folder-gone', { project: repository.goneProject })} why="folder-gone" repository={repository} /></Stage>;
  if (list?.kind === 'unread') return <Stage><Unread body={t(`unread.${list.why}`)} why={list.why} repository={repository} /></Stage>;
  if (list === undefined) {
    return <Stage>{hasFailed ? <Unread body={t('unread.unreadable')} why="unreadable" repository={repository} /> : <WaitStage mark="reading" delayed data-testid="tickets-reading" className={PAGE_WAIT_LIFT} title={t('reading')} />}</Stage>;
  }
  return <Tickets key={repository.root} root={repository.root!} opensGit={repository.isShownInGit} list={list} isStale={hasFailed} map={map} search={search} unread={(why, onAgain) => <Unread body={t(`unread.${why}`)} why={why} repository={repository} onAgain={onAgain} />} />;
}

const Frame = ({ children }: { children: ReactNode }) => (
  <main id="main" tabIndex={-1} data-testid="tickets" className="topology-ui-scale flex h-full min-h-0 flex-col break-keep bg-[color:var(--color-canvas)] text-[color:var(--color-text-primary)] outline-none">{children}</main>
);

/** The page while it has no list: one thing in the middle, under the page's name. */
function Stage({ isWide = false, children }: { isWide?: boolean; children: ReactNode }) {
  const t = useTranslations('tickets');
  return (
    <Frame>
      <PageHeaderBar title={t('title')} />
      <div className="atlas-scroll-quiet flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div className={cn(isWide ? PAGE_FRAME : PAGE_FRAME_FORM, PAGE_STAGE_FILL)}>{children}</div>
      </div>
    </Frame>
  );
}

/** Why no ticket can be shown, and what to do about it. */
function Unread({ body, why, repository, onAgain }: { body: string; why: TicketsUnread | 'folder-gone'; repository: CodeRepository; onAgain?: () => void }) {
  const t = useTranslations('tickets.unread');
  const choose = useTranslations('codeFolder')('pickerTitle');
  const navigate = useNavigate({ from: '/$locale' });
  const readAgain = () => {
    repository.readAgain();
    onAgain?.();
  };
  const again: ReadFailedAction = { label: t('again'), onClick: readAgain, testId: 'tickets-read-again' };
  // Choosing the folder allows Atlas to read it; the folder that is connected stays the same.
  const allow: ReadFailedAction = { label: t('choose'), testId: 'tickets-choose', onClick: () => void pickTauriSourceDirectory(choose).then((picked) => picked && readAgain()) };
  // Git makes a repository of the open folder, and of no other.
  const toGit: ReadFailedAction = { label: t('openGit'), testId: 'tickets-open-git', onClick: () => void navigate({ to: '/$locale/git/' }) };
  const action = why === 'not-granted' ? allow : why === 'unreadable' ? again : why === 'no-repository' && repository.isShownInGit ? toGit : undefined;
  return <ReadFailedStage data-testid="tickets-unread" data-why={why} title={t(why === 'no-repository' ? 'noPlace' : 'title')} body={body} action={action} />;
}

const OPENED_TICKET_ROW = '[data-testid="tickets-rows"] [aria-current="true"]';

const rowOf = (read: RowRead | undefined): TicketRow | null => (read?.kind === 'ticket' ? read.row : null);

function Tickets({ root, opensGit, list, isStale, map, search, unread }: { root: string; opensGit: boolean; list: TicketsRead; isStale: boolean; map: MapAsked; search: TicketsSearch; unread: (why: TicketsUnread, onAgain: () => void) => ReactNode }) {
  const t = useTranslations('tickets');
  const isMapOpening = useLocalVaultState('status').status === 'opening';
  const nowMs = useVisibleClock(AGE_TICK_MS);
  const words = useTicketWords(nowMs);
  const groups = useMemo(() => ticketGroups(list.rows, nowMs), [list, nowMs]);
  const asks = useTaskAsks(list.rows.some((read) => rowOf(read)?.state === 'waits-for-you'));

  const [last, setLast] = useArrivalMemory<TicketsSearch>(`tickets:open:${root}`, {});
  const { place } = search;
  const named = tabNamed(search);
  const [lastTab, setLastTab] = useArrivalMemory<PageTab>(`tickets:page-tab:${root}`, 'list');
  useEffect(() => {
    if (named) setLastTab(named);
  }, [named, setLastTab]);
  const hasTickets = list.rows.length > 0 || list.older > 0;
  const isRelations = hasTickets && (named ?? lastTab) === 'relations';
  // An address that names the tab says all that is open there; the rail's names none, and gets what was open last.
  const [lastRelation, setLastRelation] = useArrivalMemory<OpenedAddress>(`tickets:page-tab-relations:${root}`, {});
  const askedRelation: TicketsSearch = named === 'relations' ? search : lastRelation;
  const { line, ticket: ticketInTime } = askedRelation;
  const aboutRelation = askedRelation.about ?? (askedRelation.view === 'left-again' ? list.keeps.groups[0]?.about : undefined);
  const hereInRelations = useMemo((): OpenedAddress => ({ ticket: ticketInTime, line, about: aboutRelation }), [ticketInTime, line, aboutRelation]);
  useEffect(() => {
    if (isRelations && named) setLastRelation(hereInRelations);
  }, [isRelations, named, hereInRelations, setLastRelation]);
  const ofPlace = useTicketsOfConcept(root, place ?? null, map, list.stamp);
  const placeGroups = useMemo(() => (ofPlace.rows ? ticketGroups(ofPlace.rows, nowMs) : null), [ofPlace.rows, nowMs]);
  /** What the list has open; behind Relations, what it had. */
  const asked = named === 'list' ? search : last;
  const { view, about } = asked;
  /** The branch a new ticket is written for, which has its own half-written words. */
  const branchOfNew = view === 'new' ? about : undefined;
  const [draft, setDraft] = useArrivalMemory<string>(`tickets:new:${root}${branchOfNew ? `:${branchOfNew}` : ''}`, '', (value) => value.trim() !== '');
  // Without one in the address the ticket already open stays, however the list moves around it.
  const isListed = list.rows.some((read) => numberOfRead(read) === last.ticket);
  const standing = isListed ? last.ticket! : firstTicketOf(groups);
  // The first of a concept's tickets is opened once, and stays while the list moves around it.
  const [firstOf, setFirstOf] = useState<{ place: string; ticket: string } | null>(null);
  const firstOfPlace = placeGroups && firstTicketOf(placeGroups);
  if (place !== undefined && firstOfPlace && firstOf?.place !== place) setFirstOf({ place, ticket: firstOfPlace });
  const isPlaceRead = placeGroups === null ? ofPlace.hasFailed : placeGroups.length > 0 || !ofPlace.isStillReading;
  const inPlace = firstOf?.place === place && firstOf ? firstOf.ticket : (firstOfPlace ?? (isPlaceRead ? standing : null));
  const opened = view ? null : ((named === 'relations' ? undefined : search.ticket) ?? (place === undefined ? standing : inPlace));
  // Behind a page that is no ticket the ticket that was open waits.
  const kept = opened ?? last.ticket;
  const latestLast = useLatestRef(last);
  useEffect(() => {
    if (isRelations) return;
    // Not again as `last` alone moves: a press writes it a moment before the address it leads to.
    const { current } = latestLast;
    if (current.ticket !== kept || current.view !== view || current.about !== about) setLast({ ticket: kept, view, about });
  }, [isRelations, kept, view, about, latestLast, setLast]);

  const replaceSearch = useReplaceSearch<TicketsSearch>();
  const open = (to: TicketsSearch) => {
    setLast({ ...to, ticket: to.ticket ?? kept });
    void replaceSearch((previous) => ({ ...previous, ...NOTHING_CHOSEN, ...to }));
  };
  const focus = useFocusIntent();
  const isNarrow = usePageFolds('wide');
  /** For a press whose own place goes away with what it did. */
  const openAndLand = (to: TicketsSearch) => {
    open(to);
    focus.focus(() => document.querySelector<HTMLElement>(to.ticket ? `[data-testid="ticket-row-${to.ticket}"]` : '[data-testid="tickets-new"]'));
  };

  const stepTo = useStepSearch();
  const stepToMap = useStepToMap();
  const isTabPressed = useRef(false);
  const showTab = (tab: PageTab) => {
    isTabPressed.current = true;
    setLastTab(tab);
    const to: TicketsSearch = tab === 'relations' ? { tab, ...lastRelation } : last.view ? { view: last.view, about: last.about } : { ticket: last.ticket };
    void replaceSearch((previous) => ({ ...previous, ...NOTHING_CHOSEN, ...to }));
  };
  // Whatever else than a tab changes the tab, a press on it or Back, leads to what stands open there.
  const wasRelations = useRef(isRelations);
  useEffect(() => {
    if (wasRelations.current === isRelations) return;
    wasRelations.current = isRelations;
    if (isTabPressed.current) {
      isTabPressed.current = false;
      return;
    }
    const row = isRelations ? focusOfRelations(last.ticket) : document.querySelector<HTMLElement>(OPENED_TICKET_ROW);
    focusWithoutTooltip(row);
    // On a narrow page the row is folded away with its list, and takes no focus.
    if (row === null || document.activeElement !== row) document.getElementById('main')?.focus({ preventScroll: true });
  }, [isRelations, last.ticket]);
  const openFromRelations = (ticket: string) => {
    setLast({ ticket });
    void stepTo({ tab: 'relations', ...hereInRelations }, { ticket });
  };

  const closePlace = () => void replaceSearch((previous) => ({ ...previous, place: undefined, ticket: opened ?? previous.ticket }));

  useShownRepository(root);
  /** For what a press comes to: it may outlive this screen. Elsewhere the ticket is only what the way back opens, and another repository's tickets stay as they are. */
  const landIfShown = (ticket: string | undefined) => {
    if (isShownRepository(root)) openAndLand({ ticket });
    else setLast({ ticket });
  };
  const showInRelations = useCallback((opened: OpenedAddress) => void replaceSearch((previous) => ({ ...previous, ...NOTHING_CHOSEN, tab: 'relations', ...opened })), [replaceSearch]);
  const landFromRelations = (ticket: string) => {
    if (!isShownRepository(root)) {
      setLastTab('list');
      setLast({ ticket });
      return;
    }
    openFromRelations(ticket);
    focus.focus(() => document.querySelector<HTMLElement>(`[data-testid="ticket-row-${ticket}"]`));
  };

  if (!hasTickets && !view) {
    return <Stage isWide><FirstScreen root={root} withoutTicket={list.withoutTicket.length} onWrite={() => open({ view: 'new' })} onWithoutTicket={() => open({ view: 'without-ticket' })} /></Stage>;
  }
  const page =
    view === 'new' ? <NewTicket key={branchOfNew} root={root} of={branchOfNew === undefined ? undefined : branchIn(list, branchOfNew)} onOpen={(ticket) => open({ ticket })} draft={draft} onDraft={setDraft} onCancel={() => (branchOfNew ? open({ view: 'without-ticket' }) : openAndLand({ ticket: kept }))} words={words} onMade={(number) => { setDraft(''); landIfShown(number); }} />
    : view === 'without-ticket' ? <WithoutTicketPane root={root} map={map} words={words} onWrite={(branch) => open({ view: 'new', about: branch })} />
    : opened === null ? (place === undefined || isPlaceRead ? null : <div className="relative h-[60dvh]"><WaitStage mark="reading" delayed data-testid="tickets-place-reading" title={t('reading')} /></div>)
    : <OpenedPane key={opened} root={root} opensGit={opensGit} number={opened} map={map} list={list} asks={asks} words={words} onSeeAll={(label) => void stepTo({ ticket: opened }, { tab: 'relations', about: label })} onSeeLine={(line) => void stepTo({ ticket: opened }, { tab: 'relations', line })} onOpen={(ticket) => open({ ticket })} onAgain={(asked) => { setDraft(asked); open({ view: 'new' }); }} onRemoved={() => landIfShown(firstTicketOf(placeGroups?.length ? placeGroups : groups, opened) ?? undefined)} onPutBack={landIfShown} />;
  const row = rowOf([...list.rows, ...(ofPlace.rows ?? [])].find((read) => numberOfRead(read) === opened));
  const [first] = groups;
  const holds: ListHolds = place === undefined ? { name: 'tickets', count: first?.kind === 'open' ? first.tickets.length : 0 } : { name: 'ticketsOfConcept', count: countOf(ofPlace) };
  // Of a concept's tickets a narrow page shows the list until one is chosen, and where there are none it says so.
  const isListFirst = place !== undefined && !view && (search.ticket === undefined || (isPlaceRead && placeGroups?.length === 0));
  return (
    <TwoPanes
      tab={hasTickets ? (isRelations ? 'relations' : 'list') : null}
      onTab={showTab}
      relations={(showTicket) => (
        <Relations
          root={root}
          map={map ?? (isMapOpening ? undefined : null)}
          list={list}
          nowMs={nowMs}
          asked={askedRelation}
          words={words}
          unread={unread}
          onShow={showInRelations}
          onOpen={(ticket) => { showTicket(); openFromRelations(ticket); }}
          onMade={(ticket) => { showTicket(); landFromRelations(ticket); }}
          onMap={(line) => void stepToMap({ tab: 'relations', line }, line)}
        />
      )}
      hasPage={page !== null && !isListFirst}
      holds={holds}
      head={view === 'new' ? <PageName name={t('new')} /> : opened ? <PageName name={opened} row={row} words={words} /> : null}
      side={(showList) => <TicketsSide root={root} map={map} list={list} groups={groups} opened={isListFirst && isNarrow ? null : opened} view={view} isStale={isStale} nowMs={nowMs} questionOf={(read) => questionTextOf(rowOf(read), asks)} words={words} onOpen={open} place={place === undefined ? null : { concept: place, search: ofPlace, groups: placeGroups, onClose: () => { showList(); closePlace(); } }} />}
    >
      {page}
    </TwoPanes>
  );
}

/** As it is written: `50+` where there are more, and nothing while old tickets may still add to it. */
const countOf = ({ rows, hasMore, isStillReading }: TicketSearch) => (rows === null ? null : hasMore ? `${rows.length}+` : isStillReading ? null : rows.length);

function branchIn(list: TicketsRead, name: string): BranchOfNew {
  const without = list.withoutTicket.find(({ branch }) => branch === name);
  if (without) return { name, is: 'without', folder: without.folder };
  const ticket = list.rows.map(rowOf).find((row) => row?.branch === name);
  return ticket ? { name, is: 'has', ticket: ticket.number } : { name, is: 'gone' };
}

/** The page's name; of a ticket also who took it, on which branch, and when. */
function PageName({ name, row = null, words }: { name: string; row?: TicketRow | null; words?: TicketWords }) {
  const t = useTranslations('tickets');
  const mark = agentProductMark(row?.agent);
  const branch = row?.branch;
  return (
    <>
      <span className="flex-none whitespace-nowrap text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] tabular-nums">{name}</span>
      {row?.agent ? (
        <span data-testid="ticket-agent" className="flex flex-none items-center gap-1.5 whitespace-nowrap text-body text-[color:var(--color-text-secondary)] @max-[960px]/page:hidden">
          {mark ? <MakerMark src={mark} size="control" /> : null}
          {agentProductName(row.agent) ?? row.agent}
        </span>
      ) : null}
      {branch ? (
        <span title={branch} data-testid="ticket-branch" className="flex min-w-0 items-center gap-1.5 text-[color:var(--color-text-tertiary)]">
          <GitBranch aria-hidden size={14} className="flex-none" />
          <span className="sr-only">{t('branch')}</span>
          <span className="truncate font-mono text-code leading-code">{branch}</span>
        </span>
      ) : null}
      {row?.beganAt && words ? <span className="flex-none whitespace-nowrap text-body tabular-nums text-[color:var(--color-text-tertiary)] @max-wide/page:hidden">{t('beganAt', { time: words.clock(row.beganAt) })}</span> : null}
    </>
  );
}

interface ListHolds {
  name: PageListName;
  count: number | string | null;
}

const PAGE_TABS: readonly PageTab[] = ['list', 'relations'];
const LIST_PANEL = { role: 'tabpanel', id: 'tickets-tabpanel-list', 'aria-labelledby': 'tickets-tab-list' } as const;

interface TwoPanesProps {
  /** `null` while there is no ticket, and no tabs with it. */
  tab: PageTab | null;
  onTab: (tab: PageTab) => void;
  relations: (showTicket: () => void) => ReactNode;
  hasPage: boolean;
  holds: ListHolds;
  head: ReactNode;
  side: (showList: () => void) => ReactNode;
  children: ReactNode;
}

/** The two tabs under one bar. List is the list and the page beside it, one at a time where the window is narrow. */
function TwoPanes({ tab, onTab, relations, hasPage, holds, head, side, children }: TwoPanesProps) {
  const t = useTranslations('tickets');
  const listId = useId();
  const folded = useFoldedList(hasPage, '[data-row]');
  const { buttonRef } = folded;
  const folds = usePageFolds('wide');
  const isStacked = usePageFolds('fold');
  const isRelations = tab === 'relations';
  // The first ticket that is chosen takes the list away, and the row that was pressed with it.
  useLayoutEffect(() => {
    const focused = document.activeElement;
    if (hasPage && focused instanceof HTMLElement && focused.closest('[data-row]') && focused.offsetParent === null) buttonRef.current?.focus({ preventScroll: true });
  }, [hasPage, buttonRef]);
  const listButton = <PageListButton list={folded} name={holds.name} count={holds.count} controls={listId} foldsAt="wide" isPressable={hasPage} />;
  return (
    <Frame>
      <PageHeaderBar
        foldsAt="wide"
        title={t('title')}
        tabsBelowAt="fold"
        tabs={tab ? <TabBar placement="toolbar" idPrefix="tickets" testId="tickets-tabs" ariaLabel={t('title')} activeKey={tab} onSelect={(key) => onTab(key as PageTab)} items={PAGE_TABS.map((key) => ({ key, label: t(`pageTabs.${key}`) }))} /> : undefined}
        list={isStacked && !isRelations ? listButton : undefined}
        // Relations keeps the columns with nothing in them: the folder's name would else grow and push the tabs from under the pointer.
        columns={isStacked ? undefined : { from: NAMES_END_PX, content: isRelations ? null : <div className={cn('absolute inset-y-0 right-[max(var(--app-title-bar-end-room,0px),1.25rem)] flex items-center gap-4', HEAD_START)}>{listButton}{folds && !hasPage ? null : head}</div> }}
        meta={isStacked && !isRelations && hasPage && head ? <div className="flex min-w-0 max-w-[calc(100cqw-380px)] items-center gap-4">{head}</div> : undefined}
      />
      {isRelations ? relations(folded.showContent) : (
      <div {...(tab ? LIST_PANEL : {})} className="flex min-h-0 flex-1">
        <nav aria-label={t('title')} id={listId} data-testid="tickets-list" onClickCapture={folded.onClickCapture} className={cn('flex min-w-0 flex-none flex-col @max-wide/page:w-full', LIST_WIDTH, !folded.isShown && FOLDED_AWAY_WIDE)}>
          {side(folded.showList)}
        </nav>
        <Area left="foldWide" right="sheet" data-testid="tickets-page" className={cn('atlas-scroll-quiet @container/ticket flex-1 overflow-y-auto', folded.isShown && FOLDED_AWAY_WIDE)}>
          <div className="mx-auto w-full max-w-[1440px] px-6 pb-10 pt-5 [--ticket-names:180px] @wide/page:px-10 @wide/page:pt-5.5 @min-[900px]/ticket:[--ticket-names:236px] @min-[1060px]/ticket:[--ticket-names:270px] @min-[1160px]/ticket:[--ticket-names:312px] @max-[1000px]/ticket:[--ticket-stub-w:268px] @max-[720px]/ticket:[--ticket-stub-w:200px]">{children}</div>
        </Area>
      </div>
      )}
    </Frame>
  );
}

/** Nothing is said of a question that is not known. */
const questionTextOf = (row: TicketRow | null, asks: readonly TaskAsk[]): string | null => (row?.state === 'waits-for-you' ? (questionOf(asks, row.task)?.text ?? null) : null);

function WithoutTicketPane({ root, map, words, onWrite }: { root: string; map: MapAsked; words: TicketWords; onWrite: (branch: string) => void }) {
  return <WithoutTicket work={useWorkWithoutTicket(root, map)} words={words} onWrite={onWrite} />;
}

interface OpenedPaneProps {
  root: string;
  opensGit: boolean;
  number: string;
  map: MapAsked;
  list: TicketsRead;
  asks: readonly TaskAsk[];
  words: TicketWords;
  onSeeAll: (about: string) => void;
  onSeeLine: (line: string) => void;
  onOpen: (number: string) => void;
  onAgain: (asked: string) => void;
  onRemoved: () => void;
  onPutBack: (number: string) => void;
}

function OpenedPane({ root, opensGit, number, map, list, asks, words, onSeeAll, onSeeLine, onOpen, onAgain, onRemoved, onPutBack }: OpenedPaneProps) {
  const t = useTranslations('tickets');
  const [attempt, setAttempt] = useState(0);
  const listed = rowOf(list.rows.find((read) => numberOfRead(read) === number));
  const { value, hasFailed } = useOpenTicket(root, number, map, { attempt, isAtWork: listed != null && isWorkedOn(listed) && listed.agentNow === 'works' });
  if (value === undefined && !hasFailed) {
    return (
      <>
        {listed ? <OpenedHead title={listed.title} /> : null}
        <div className="relative h-[60dvh]"><WaitStage mark="reading" delayed data-testid="ticket-reading" title={t('reading')} /></div>
      </>
    );
  }
  if (value?.kind === 'damaged' || value?.kind === 'newer') return <Unreadable number={number} read={value} root={root} onReadAgain={() => setAttempt(attempt + 1)} />;
  if (value?.kind !== 'open') return <p role="status" data-testid="ticket-not-shown" className="mx-auto max-w-md py-16 text-center text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">{t(value?.kind === 'gone' ? 'opened.gone' : 'opened.unread')}</p>;
  const { ticket } = value;
  const { state, task } = ticket.row;
  const alone = { ticket, root, words, onRemoved, onPutBack };
  return (
    <div data-testid="ticket-open" data-ticket={number} data-state={state}>
      {state === 'not-taken' ? <><NotTaken {...alone} /><BelowTicket ticket={ticket} root={root} words={words} onSeeLine={onSeeLine} /></>
      : <OpenedTicket {...alone} opensGit={opensGit} list={list} question={state === 'waits-for-you' ? questionOf(asks, task) : null} onSeeAll={onSeeAll} onSeeLine={onSeeLine} onOpen={onOpen} onAgain={onAgain} />}
    </div>
  );
}
