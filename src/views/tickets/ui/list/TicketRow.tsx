import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { agentProductMark, agentProductName } from '@/entities/agent-usage';
import type { RowRead, TicketRow as Row } from '@/shared/contract/tickets';
import { cn } from '@/shared/lib/cn';
import { Tooltip } from '@/shared/ui/hints/tooltip';
import { MakerMark } from '@/shared/ui/marks/service-marks/vendor-mark';
import { pageRowClass } from '@/shared/ui/page-ground';

import { numberOfRead } from '../../model/ticket-groups';
import { standingOf, type TicketStanding } from '../../model/ticket-standing';
import { Standing, StandingMark, standingTime } from '../Standing';
import type { TicketWords } from '../use-ticket-words';

const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]';
const TITLE = 'min-w-0 truncate text-body-lg leading-body-lg';
const TERTIARY = 'text-[color:var(--color-text-tertiary)]';

const isCut = (trigger: HTMLElement) => {
  const title = trigger.querySelector<HTMLElement>('[data-row-title]');
  return title !== null && title.scrollWidth > title.clientWidth;
};

/** More tickets with the same files are counted, so that the places after them are still seen. */
const NAMED_TICKETS = 2;

function Pressed({ number, title, isOpened, className, isWhole = false, onOpen, children }: { number: string; title: string; isOpened: boolean; className: string; isWhole?: boolean; onOpen: (number: string) => void; children: ReactNode }) {
  return (
    <Tooltip content={title} side="right" description={null} showsWhen={isCut}>
      <button
        type="button"
        data-row
        data-slip={isWhole ? 'whole' : undefined}
        data-testid={`ticket-row-${number}`}
        aria-current={isOpened ? 'true' : undefined}
        onClick={() => onOpen(number)}
        className={cn('ticket-slip ml-2 text-left text-body leading-body', FOCUS, className)}
      >
        {children}
      </button>
    </Tooltip>
  );
}

/** A ticket's number, and before it the mark of its state where the row has no room for the word. */
function RowNumber({ children, className, standing }: { children: string; className?: string; standing?: TicketStanding }) {
  const t = useTranslations('tickets.standing');
  return (
    <span className={cn('flex items-center gap-2 whitespace-nowrap pl-3.25 tabular-nums', className)}>
      {standing ? <><StandingMark standing={standing} /><span className="sr-only">{t(standing)}</span></> : null}
      {children}
    </span>
  );
}

export interface TicketRowProps {
  read: RowRead;
  isOpened: boolean;
  /** What its agent asks the person, where that is known. */
  question: string | null;
  words: TicketWords;
  onOpen: (number: string) => void;
}

/** One ticket of the list, in the form of what became of it: whole while it is open, a line with the mark of its state before anybody takes it and once it is merged. */
export function TicketRow({ read, isOpened, question, words, onOpen }: TicketRowProps) {
  const t = useTranslations('tickets');
  const number = numberOfRead(read);
  if (read.kind !== 'ticket') {
    return <StubRow number={number} title={t(read.kind === 'newer' ? 'row.newer' : 'row.notInForm')} isOpened={isOpened} standing="not-known" onOpen={onOpen} />;
  }
  const { row } = read;
  if (row.state === 'merged') return <MergedRow row={row} isOpened={isOpened} onOpen={onOpen} />;
  if (row.state === 'not-taken') return <StubRow number={number} title={row.title} standing="not-begun" isOpened={isOpened} onOpen={onOpen} />;
  if (row.state === 'gone' || row.state === 'not-known') {
    return <StubRow number={number} title={row.title} standing={row.state} why={t(`standing.${row.state}`)} isOpened={isOpened} onOpen={onOpen} />;
  }
  return <OpenRow row={row} isOpened={isOpened} question={question} words={words} onOpen={onOpen} />;
}

function OpenRow({ row, isOpened, question, words, onOpen }: { row: Row } & Omit<TicketRowProps, 'read'>) {
  const t = useTranslations('tickets');
  const waits = row.state === 'waits-for-you';
  const known = row.places.filter(words.isOnMap);
  const offMap = row.places.length - known.length;
  const outside = row.outside ? t('row.outside', { count: row.outside }) : null;
  const asks = waits ? question : null;
  // The line is cut at its end, so what a person has to act on stands before the places.
  const facts = [
    ...(outside ? [outside] : []),
    ...(row.sharesWith.length > 0 ? [row.sharesWith.length > NAMED_TICKETS ? t('row.sharesWithMany', { count: row.sharesWith.length }) : t('row.sharesWith', { tickets: row.sharesWith.join(', ') })] : []),
    ...known.map(words.place),
    ...(offMap > 0 ? [t('row.offMap', { count: offMap })] : []),
  ].join(', ');
  const mark = agentProductMark(row.agent);
  return (
    <WholeRow
      number={row.number}
      title={row.title}
      isOpened={isOpened}
      onOpen={onOpen}
      standing={standingOf(row)}
      time={standingTime(row, words)}
      facts={
        asks ? <span className="text-[color:var(--color-text-primary)]">{asks}</span> : (
          <>
            {mark ? <span className="mr-1.5 inline-flex align-[-2px]"><MakerMark src={mark} size="line" /></span> : null}
            {row.agent ? <span className="sr-only">{agentProductName(row.agent) ?? row.agent} </span> : null}
            {facts}
          </>
        )
      }
      aside={asks ? outside : null}
    />
  );
}

function WholeRow({ number, title, standing, time, isOpened, onOpen, facts, aside = null }: { number: string; title: string; standing: TicketStanding; time: string | null; isOpened: boolean; onOpen: (number: string) => void; facts: ReactNode; aside?: string | null }) {
  const end = isOpened ? 'pr-5.75' : 'pr-3.25';
  return (
    <Pressed number={number} title={title} isOpened={isOpened} isWhole onOpen={onOpen} className={cn('h-15 content-center rounded-card grid-rows-[var(--leading-body-lg)_var(--leading-body)]', isOpened ? 'w-[calc(100%-0.5rem)] rounded-r-none' : 'w-[calc(100%-1.125rem)]')}>
      <RowNumber className="leading-body-lg text-[color:var(--color-text-secondary)]">{number}</RowNumber>
      <span className={cn('flex min-w-0 items-baseline gap-2.5 pl-3.5', end)}>
        <span data-row-title className={cn(TITLE, 'flex-1 text-[color:var(--color-text-primary)]', isOpened && 'font-[var(--font-weight-emphasis)]')}>{title}</span>
        <span className={cn('flex-none whitespace-nowrap tabular-nums', TERTIARY)}>{time}</span>
      </span>
      <span className="min-w-0 pl-3.25"><Standing standing={standing} /></span>
      <span className={cn('flex min-w-0 gap-2.5 whitespace-nowrap pl-3.5', TERTIARY, end)}>
        <span className="min-w-0 flex-1 truncate">{facts}</span>
        {aside ? <span className="flex-none tabular-nums">{aside}</span> : null}
      </span>
    </Pressed>
  );
}

const FLAT = 'items-center rounded-card transition-colors hover:bg-[color:var(--color-overlay-1)] active:bg-[color:var(--color-overlay-2)]';

/** A row without paper: it lies on the list's ground, and the open one on the page's. */
const flatClass = (isOpened: boolean) => (isOpened ? cn(pageRowClass(true, 'pr-5.5'), 'w-[calc(100%-0.5rem)] pr-5.75 text-[color:var(--color-text-primary)]') : cn(FLAT, 'w-[calc(100%-1.125rem)] pr-3.25'));

/** `why`: what is wrong with a ticket whose state cannot be told. The title has the room first: a reason that does not fit beside it falls off the line. */
function StubRow({ number, title, standing, why = null, isOpened, onOpen }: { number: string; title: string; standing: TicketStanding; why?: string | null; isOpened: boolean; onOpen: (number: string) => void }) {
  return (
    <Pressed number={number} title={title} isOpened={isOpened} onOpen={onOpen} className={cn('h-9 items-center grid-cols-[var(--ticket-slip-stub-w)_minmax(0,1fr)]', flatClass(isOpened))}>
      <RowNumber standing={standing} className="text-[color:var(--color-text-secondary)]">{number}</RowNumber>
      <span className="flex h-(--leading-body-lg) flex-wrap justify-between gap-x-2.5 overflow-hidden pl-3.5">
        <span data-row-title className={cn(TITLE, 'max-w-full', isOpened ? 'font-[var(--font-weight-emphasis)]' : 'text-[color:var(--color-text-secondary)]')}>{title}</span>
        {why ? <span className={cn('whitespace-nowrap leading-body-lg', TERTIARY)}>{why}</span> : null}
      </span>
    </Pressed>
  );
}

function MergedRow({ row, isOpened, onOpen }: { row: Row; isOpened: boolean; onOpen: (number: string) => void }) {
  const t = useTranslations('tickets');
  const left = row.report.kind === 'closed' && row.report.left > 0 ? row.report.left : null;
  return (
    <Pressed number={row.number} title={row.title} isOpened={isOpened} onOpen={onOpen} className={cn('h-8.5 items-center grid-cols-[var(--ticket-slip-stub-w)_minmax(0,1fr)_auto]', flatClass(isOpened))}>
      <RowNumber standing="merged" className="text-[color:var(--color-text-tertiary)]">{row.number}</RowNumber>
      <span data-row-title className={cn(TITLE, 'pl-3.5 pr-2.5', isOpened ? 'font-[var(--font-weight-emphasis)]' : 'text-[color:var(--color-text-secondary)]')}>{row.title}</span>
      <span className={cn('whitespace-nowrap tabular-nums', isOpened ? TERTIARY : 'text-[color:var(--color-text-quaternary)]')}>{left ? t('row.left', { count: left }) : null}</span>
    </Pressed>
  );
}
