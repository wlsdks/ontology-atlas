import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { GitBranch } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { heldFolderOf, useLocalVaultState } from '@/entities/vault-session';
import type { KeepsBeingLeft, RowRead, TicketRow, TicketsListOutput, TicketsUnread } from '@/shared/contract/tickets';
import type { TaskAsk } from '@/shared/contract/task-asks';
import { cn } from '@/shared/lib/cn';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import type { TicketsSearch } from '@/shared/lib/navigation/screen-searches';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { FOLDED_AWAY_WIDE, useFoldedList } from '@/shared/lib/navigation/use-folded-list';
import { usePageFolds } from '@/shared/lib/navigation/use-page-folds';
import { useReplaceSearch } from '@/shared/lib/navigation/use-replace-search';
import { useGitLook } from '@/shared/lib/open-vault/git-look';
import { useVisibleClock } from '@/shared/lib/render-timing/use-visible-clock';
import { useOpenTicket, useTickets } from '@/shared/lib/tickets/use-tickets';
import { useWorkWithoutTicket } from '@/shared/lib/tickets/use-work-without-ticket';
import { pickTauriSourceDirectory } from '@/shared/lib/vault-folder/native-vault/tauri-project-source';
import { PageHeaderBar, WaitStage } from '@/shared/ui';
import { PageListButton } from '@/shared/ui/layout/page-list-button';
import { ReadFailedStage, type ReadFailedAction } from '@/shared/ui/status/read-failed-stage';
import { PAGE_FRAME, PAGE_FRAME_FORM, PAGE_STAGE_FILL, PAGE_WAIT_LIFT } from '@/shared/ui/tokens/page-frame';

import { questionOf } from '../model/task-asks';
import { firstTicketOf, numberOfRead, ticketGroups } from '../model/ticket-groups';
import { isShownRepository, useShownRepository } from '../model/shown-repository';
import { useTaskAsks } from '../model/use-task-asks';
import { useTicketRepository, type TicketRepository } from '../model/use-ticket-repository';
import { FirstScreen } from './beside/FirstScreen';
import { LeftAgain } from './beside/LeftAgain';
import { NewTicket } from './beside/NewTicket';
import { WithoutTicket } from './beside/WithoutTicket';
import { TicketsSide } from './list/TicketsSide';
import { BelowTicket } from './opened/BelowTicket';
import { OpenedTicket } from './opened/OpenedTicket';
import { Gone, NotTaken } from './opened/StubAlone';
import { Unreadable } from './opened/Unreadable';
import { useTicketWords, type TicketWords } from './use-ticket-words';

/** How often the ages move while the page is open. */
const AGE_TICK_MS = 30_000;
/** The list at its narrowest: the page's name and the folder's stand before it ends. */
const NAMES_END_PX = 400;
const LIST_WIDTH = 'w-100 @min-[1540px]/page:w-110 @min-[1840px]/page:w-120';
const HEAD_START = 'left-110 @min-[1540px]/page:left-120 @min-[1840px]/page:left-130';

function useMapAsked() {
  const { manifest } = useLocalVaultState('manifest');
  const look = useGitLook();
  const at = heldFolderOf(manifest)?.identity ?? null;
  return at && { ...at, look };
}
type MapAsked = ReturnType<typeof useMapAsked>;
type Read = Extract<TicketsListOutput, { kind: 'read' }>;

/** Tickets: every piece of work an agent wrote down, and beside the list the one that is opened. */
export function TicketsPage({ search }: { search: TicketsSearch }) {
  const t = useTranslations('tickets');
  const repository = useTicketRepository();
  const map = useMapAsked();
  const { value: list, hasFailed } = useTickets(repository.root, map, repository.attempt);

  if (repository.goneProject !== null) return <Stage><Unread body={t('unread.folder-gone', { project: repository.goneProject })} why="folder-gone" repository={repository} /></Stage>;
  if (list?.kind === 'unread') return <Stage><Unread body={t(`unread.${list.why}`)} why={list.why} repository={repository} /></Stage>;
  if (list === undefined) {
    return <Stage>{hasFailed ? <Unread body={t('unread.unreadable')} why="unreadable" repository={repository} /> : <WaitStage mark="reading" delayed data-testid="tickets-reading" className={PAGE_WAIT_LIFT} title={t('reading')} />}</Stage>;
  }
  return <Tickets key={repository.root} root={repository.root!} list={list} isStale={hasFailed} map={map} search={search} />;
}

const Frame = ({ children }: { children: ReactNode }) => (
  <main id="main" tabIndex={-1} data-testid="tickets" className="topology-ui-scale flex h-full min-h-0 flex-col break-keep bg-[color:var(--color-canvas)] text-[color:var(--color-text-primary)] outline-none">{children}</main>
);

/** The page while it has no list: one thing in the middle, under the page's name. */
function Stage({ isWide = false, children }: { isWide?: boolean; children: ReactNode }) {
  const t = useTranslations('tickets');
  return (
    <Frame>
      <PageHeaderBar frame="panes" title={t('title')} />
      <div className="atlas-scroll-quiet flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div className={cn(isWide ? PAGE_FRAME : PAGE_FRAME_FORM, PAGE_STAGE_FILL)}>{children}</div>
      </div>
    </Frame>
  );
}

/** Why no ticket can be shown, and what to do about it. */
function Unread({ body, why, repository }: { body: string; why: TicketsUnread | 'folder-gone'; repository: TicketRepository }) {
  const t = useTranslations('tickets.unread');
  const choose = useTranslations('codeFolder')('pickerTitle');
  const again: ReadFailedAction = { label: t('again'), onClick: repository.readAgain, testId: 'tickets-read-again' };
  // Choosing the folder allows Atlas to read it; the folder that is connected stays the same.
  const allow: ReadFailedAction = { label: t('choose'), testId: 'tickets-choose', onClick: () => void pickTauriSourceDirectory(choose).then((picked) => picked && repository.readAgain()) };
  const action = why === 'not-granted' ? allow : why === 'unreadable' ? again : undefined;
  return <ReadFailedStage data-testid="tickets-unread" data-why={why} title={t(why === 'no-repository' ? 'noPlace' : 'title')} body={body} action={action} />;
}

const rowOf = (read: RowRead | undefined): TicketRow | null => (read?.kind === 'ticket' ? read.row : null);

function Tickets({ root, list, isStale, map, search }: { root: string; list: Read; isStale: boolean; map: MapAsked; search: TicketsSearch }) {
  const t = useTranslations('tickets');
  const nowMs = useVisibleClock(AGE_TICK_MS);
  const words = useTicketWords(nowMs);
  const groups = useMemo(() => ticketGroups(list.rows, nowMs), [list, nowMs]);
  const asks = useTaskAsks(list.rows.some((read) => rowOf(read)?.state === 'waits-for-you'));

  const [last, setLast] = useArrivalMemory<TicketsSearch>(`tickets:open:${root}`, {});
  const [draft, setDraft] = useArrivalMemory<string>(`tickets:new:${root}`, '', (value) => value.trim() !== '');
  const asked = search.view || search.ticket ? search : last;
  const { view, about } = asked;
  // Without one in the address the ticket already open stays, however the list moves around it.
  const isListed = list.rows.some((read) => numberOfRead(read) === asked.ticket);
  const opened = view ? null : (search.ticket ?? (isListed ? asked.ticket! : firstTicketOf(groups)));
  // Behind a page that is no ticket the ticket that was open waits.
  const kept = opened ?? last.ticket;
  useEffect(() => {
    if (last.ticket !== kept || last.view !== view || last.about !== about) setLast({ ticket: kept, view, about });
  }, [kept, view, about, last, setLast]);

  const replaceSearch = useReplaceSearch<TicketsSearch>();
  const open = (to: TicketsSearch) => {
    setLast({ ...to, ticket: to.ticket ?? kept });
    void replaceSearch((previous) => ({ ...previous, ticket: undefined, view: undefined, about: undefined, ...to }));
  };
  const focus = useFocusIntent();
  /** For a press whose own place goes away with what it did. */
  const openAndLand = (to: TicketsSearch) => {
    open(to);
    focus.focus(() => document.querySelector<HTMLElement>(to.ticket ? `[data-testid="ticket-row-${to.ticket}"]` : '[data-testid="tickets-new"]'));
  };

  useShownRepository(root);
  /** An Undo outlives this screen: elsewhere the ticket is only what the way back opens, and another repository's tickets stay as they are. */
  const showAgain = (number: string) => {
    if (isShownRepository(root)) openAndLand({ ticket: number });
    else setLast({ ticket: number });
  };

  if (list.rows.length === 0 && list.older === 0 && !view) {
    return <Stage isWide><FirstScreen root={root} withoutTicket={list.withoutTicket.length} onWrite={() => open({ view: 'new' })} onWithoutTicket={() => open({ view: 'without-ticket' })} /></Stage>;
  }
  const page =
    view === 'new' ? <NewTicket root={root} draft={draft} onDraft={setDraft} onCancel={() => openAndLand({ ticket: kept })} words={words} onMade={(number) => { setDraft(''); openAndLand({ ticket: number }); }} />
    : view === 'without-ticket' ? <WithoutTicketPane root={root} map={map} words={words} />
    : view === 'left-again' ? <LeftAgain keeps={list.keeps} about={about} root={root} onChoose={(label) => open({ view: 'left-again', about: label })} onOpen={(ticket) => open({ ticket })} />
    : opened === null ? null
    : <OpenedPane key={opened} root={root} number={opened} map={map} keeps={list.keeps} asks={asks} words={words} onSeeAll={(label) => open({ view: 'left-again', about: label })} onOpen={(ticket) => open({ ticket })} onAgain={(asked) => { setDraft(asked); open({ view: 'new' }); }} onRemoved={() => openAndLand({ ticket: firstTicketOf(groups, opened) ?? undefined })} onPutBack={showAgain} />;
  const row = rowOf(list.rows.find((read) => numberOfRead(read) === opened));
  const [first] = groups;
  const openCount = first?.kind === 'open' ? first.tickets.length : 0;
  return (
    <TwoPanes
      hasPage={page !== null}
      openCount={openCount}
      head={view === 'new' ? <PageName name={t('new')} /> : opened ? <PageName name={opened} branch={row?.branch ?? null} /> : null}
      side={<TicketsSide root={root} list={list} groups={groups} opened={opened} view={view} isStale={isStale} nowMs={nowMs} questionOf={(read) => questionTextOf(rowOf(read), asks)} words={words} onOpen={open} />}
    >
      {page}
    </TwoPanes>
  );
}

function PageName({ name, branch }: { name: string; branch?: string | null }) {
  const t = useTranslations('tickets');
  return (
    <>
      <span className="flex-none whitespace-nowrap text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] tabular-nums">{name}</span>
      {branch ? (
        <span title={branch} data-testid="ticket-branch" className="flex min-w-0 items-center gap-1.5 text-[color:var(--color-text-tertiary)]">
          <GitBranch aria-hidden size={14} className="flex-none" />
          <span className="sr-only">{t('branch')}</span>
          <span className="truncate font-mono text-code leading-code">{branch}</span>
        </span>
      ) : null}
    </>
  );
}

/** The list and the page beside it, one at a time where the window is narrow. */
function TwoPanes({ hasPage, openCount, head, side, children }: { hasPage: boolean; openCount: number; head: ReactNode; side: ReactNode; children: ReactNode }) {
  const t = useTranslations('tickets');
  const listId = useId();
  const folded = useFoldedList(hasPage, '[data-row]');
  const folds = usePageFolds('wide');
  return (
    <Frame>
      <PageHeaderBar
        frame="panes"
        foldsAt="wide"
        title={t('title')}
        list={<PageListButton list={folded} name="tickets" count={openCount} controls={listId} foldsAt="wide" />}
        columns={folds ? undefined : { from: NAMES_END_PX, content: <div className={cn('absolute inset-y-0 right-10 flex items-center gap-4', HEAD_START)}>{head}</div> }}
        meta={folds && head ? <div className="flex min-w-0 max-w-[60cqw] items-center gap-4">{head}</div> : undefined}
      />
      <div className="flex min-h-0 flex-1">
        <nav aria-label={t('title')} id={listId} data-testid="tickets-list" onClickCapture={folded.onClickCapture} className={cn('flex min-w-0 flex-none flex-col @max-wide/page:w-full', LIST_WIDTH, !folded.isShown && FOLDED_AWAY_WIDE)}>
          {side}
        </nav>
        <div data-testid="tickets-page" className={cn('atlas-scroll-quiet @container/ticket min-h-0 min-w-0 flex-1 overflow-y-auto rounded-tl-card bg-[color:var(--color-elevated)] @max-wide/page:rounded-none', folded.isShown && FOLDED_AWAY_WIDE)}>
          <div className="mx-auto w-full max-w-[1440px] px-6 pb-10 pt-5 [--ticket-names:180px] @wide/page:px-10 @wide/page:pt-5.5 @min-[900px]/ticket:[--ticket-names:236px] @min-[1060px]/ticket:[--ticket-names:270px] @min-[1160px]/ticket:[--ticket-names:312px] @max-[1000px]/ticket:[--ticket-stub-w:268px] @max-[720px]/ticket:[--ticket-stub-w:200px]">{children}</div>
        </div>
      </div>
    </Frame>
  );
}

/** Nothing is said of a question that is not known. */
const questionTextOf = (row: TicketRow | null, asks: readonly TaskAsk[]): string | null => (row?.state === 'waits-for-you' ? (questionOf(asks, row.task)?.text ?? null) : null);

function WithoutTicketPane({ root, map, words }: { root: string; map: MapAsked; words: TicketWords }) {
  return <WithoutTicket work={useWorkWithoutTicket(root, map)} words={words} />;
}

interface OpenedPaneProps {
  root: string;
  number: string;
  map: MapAsked;
  keeps: KeepsBeingLeft;
  asks: readonly TaskAsk[];
  words: TicketWords;
  onSeeAll: (about: string) => void;
  onOpen: (number: string) => void;
  onAgain: (asked: string) => void;
  onRemoved: () => void;
  onPutBack: (number: string) => void;
}

function OpenedPane({ root, number, map, keeps, asks, words, onSeeAll, onOpen, onAgain, onRemoved, onPutBack }: OpenedPaneProps) {
  const t = useTranslations('tickets.opened');
  const [attempt, setAttempt] = useState(0);
  const { value, hasFailed } = useOpenTicket(root, number, map, attempt);
  if (value === undefined && !hasFailed) return null;
  if (value?.kind === 'damaged' || value?.kind === 'newer') return <Unreadable number={number} read={value} root={root} onReadAgain={() => setAttempt(attempt + 1)} />;
  if (value?.kind !== 'open') return <p role="status" data-testid="ticket-not-shown" className="mx-auto max-w-md py-16 text-center text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">{t(value?.kind === 'gone' ? 'gone' : 'unread')}</p>;
  const { ticket } = value;
  const { state, task } = ticket.row;
  const alone = { ticket, root, words, onRemoved, onPutBack };
  return (
    <div className="motion-swap-in" data-testid="ticket-open" data-ticket={number} data-state={state}>
      {state === 'not-taken' ? <NotTaken {...alone} />
      : state === 'gone' ? <Gone {...alone} onAgain={onAgain} />
      : <OpenedTicket ticket={ticket} question={state === 'waits-for-you' ? questionOf(asks, task) : null} words={words} />}
      <BelowTicket ticket={ticket} keeps={keeps} root={root} words={words} onSeeAll={onSeeAll} onOpen={onOpen} />
    </div>
  );
}
