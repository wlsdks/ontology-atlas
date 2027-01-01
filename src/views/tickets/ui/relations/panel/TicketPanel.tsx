import { useState } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import type { LeftInTicket, OpenedTicket, TicketInTime, TicketOpenOutput, WhoSettles } from '@/shared/contract/tickets';
import { cn } from '@/shared/lib/cn';
import type { LiveFact } from '@/shared/lib/live-fact/live-facts';
import { standingOf } from '@/shared/lib/tickets/ticket-standing';
import { Button, WaitStage } from '@/shared/ui';
import { AuthoredText } from '@/shared/ui/authored-text/authored-text';
import { TextPress } from '@/shared/ui/controls/text-press';

import { saysItsState } from '../../../model/relations/picture/laid-pages';
import type { Changed, RewritesOf } from '../../../model/relations/picture/rewrites-of';
import { Standing, standingTime } from '../../Standing';
import type { TicketWords } from '../../use-ticket-words';
import { useLongDuration } from '../picture/durations';
import { PersonTab } from '../picture/PictureHead';
import { OPENED_HEAD, TERTIARY } from './marks';
import { PANEL_ROW, PanelHead, TwoPapers } from './RelationsPanel';

const PLACES_AT_FIRST = 3;
const SETTLERS: readonly (WhoSettles | null)[] = ['person', 'agent', 'another-computer', null];

export interface TicketPanelProps {
  number: string;
  /** What the picture was told of it; `undefined` of one outside of it. */
  told: TicketInTime | undefined;
  rewrites: RewritesOf;
  /** Of the tickets in the picture, and of those at the other end of a line. */
  titleOf: (number: string) => string;
  ticketOf: (number: string) => TicketInTime | undefined;
  opened: LiveFact<TicketOpenOutput>;
  words: TicketWords;
  onTicket: (number: string) => void;
  onList: (number: string) => void;
}

/** One ticket of the picture: what it is, which code it and others changed of each other, and what it left. */
export function TicketPanel({ number, told, rewrites, titleOf, ticketOf, opened: { value, hasFailed }, words, onTicket, onList }: TicketPanelProps) {
  const all = useTranslations('tickets');
  const t = useTranslations('tickets.relations.panel');
  const ticket = value?.kind === 'open' ? value.ticket : null;
  const title = ticket?.row.title ?? told?.title ?? titleOf(number);
  return (
    <TwoPapers
      head={
        <>
          <div className={cn('mb-1.5 flex items-center justify-between text-body leading-body tabular-nums', TERTIARY)}>
            {number}
            <Button variant="outline" size="xs" data-testid="tickets-panel-to-list" onClick={() => onList(number)}>{t('open')}</Button>
          </div>
          <h2 tabIndex={-1} data-opened-head={number} className={cn(OPENED_HEAD, 'mb-2 break-keep font-[var(--font-weight-emphasis)]')}>{title}</h2>
          <When told={told} ticket={ticket} words={words} />
        </>
      }
    >
      <ChangedLater told={told} by={rewrites.by} titleOf={titleOf} ticketOf={ticketOf} onTicket={onTicket} />
      {rewrites.of.length > 0 ? (
        <section data-testid="tickets-panel-changed">
          <PanelHead name={t('changed')} />
          <ChangedRows changed={rewrites.of} titleOf={titleOf} onTicket={onTicket} says={({ number: earlier, lines }) => <LinesOfAdded lines={lines} of={ticketOf(earlier)} />} said={({ number: earlier, lines }) => ({ later: number, earlier, lines, of: ticketOf(earlier) })} />
        </section>
      ) : null}
      {ticket ? <><Left left={ticket.left} /><PlacesChanged ticket={ticket} words={words} /></>
      : value === undefined && !hasFailed ? <div className="relative h-40"><WaitStage mark="reading" delayed data-testid="tickets-panel-reading" title={all('reading')} /></div>
      : <p role="status" data-testid="tickets-panel-unread" className={cn('mt-4.5 text-body leading-body', TERTIARY)}>{value && value.kind !== 'gone' ? all(`unreadable.${value.kind as 'damaged' | 'newer'}`) : all(value?.kind === 'gone' ? 'opened.gone' : 'opened.unread')}</p>}
    </TwoPapers>
  );
}

/** When it ran, or how it stands, and how many of its conditions were seen met. */
function When({ told, ticket, words }: { told: TicketInTime | undefined; ticket: OpenedTicket | null; words: TicketWords }) {
  const all = useTranslations('tickets');
  const t = useTranslations('tickets.relations.panel');
  const format = useFormatter();
  const longDuration = useLongDuration();
  const beganAt = told?.beganAt ?? ticket?.row.beganAt ?? null;
  const endedAt = told?.endedAt ?? null;
  const isOver = told !== undefined && !saysItsState(told) && beganAt !== null && endedAt !== null;
  const row = ticket?.row;
  const conditions = ticket?.doneWhen ?? [];
  const met = conditions.filter((each) => each.met === 'met' && each.checkedAt !== null).length;
  const isSameDay = isOver && new Date(beganAt).toDateString() === new Date(endedAt).toDateString();
  const endClock = isSameDay ? format.dateTime(Date.parse(endedAt), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : isOver ? words.clock(endedAt) : '';
  return (
    <p className={cn('flex flex-wrap items-center gap-x-2 text-body leading-body tabular-nums', TERTIARY)}>
      {isOver ? <><span>{t('ran', { from: words.clock(beganAt), to: endClock })}</span><span>{longDuration(Date.parse(endedAt) - Date.parse(beganAt))}</span></> : row ? <><Standing standing={standingOf(row)} /><span>{standingTime(row, words)}</span></> : null}
      {conditions.length > 0 ? <span>{all('history.met', { of: conditions.length, met })}</span> : null}
    </p>
  );
}

function LinesOfAdded({ lines, of }: { lines: number; of: TicketInTime | undefined }) {
  const t = useTranslations('tickets.relations');
  return <>{of?.lines.kind === 'read' ? t('panel.ofLines', { t: of.lines.added, n: lines }) : t('picture.lines', { n: lines })}</>;
}

/** How much of what it added is from others now: a bar as long as all it added, with a part for each later ticket. */
function ChangedLater({ told, by, titleOf, ticketOf, onTicket }: Pick<TicketPanelProps, 'told' | 'titleOf' | 'ticketOf' | 'onTicket'> & { by: readonly Changed[] }) {
  const t = useTranslations('tickets.relations');
  const lines = told?.lines;
  if (lines?.kind === 'gone' || lines?.kind === 'untold' || (lines?.kind === 'reading' && by.length === 0)) {
    return (
      <section data-testid="tickets-panel-changed-by">
        <PanelHead name={t('panel.changedBy')} />
        <p className={cn('text-body leading-body', TERTIARY)}>{t(lines.kind === 'reading' ? 'picture.reading' : `panel.${lines.kind}`)}</p>
      </section>
    );
  }
  if (told === undefined || by.length === 0) return null;
  const added = lines?.kind === 'read' ? lines.added : null;
  const changed = by.reduce((sum, each) => sum + each.lines, 0);
  // A line that a merged ticket replaced is gone; two that are not merged can both replace the same one.
  const isEachOnce = by.filter(({ number }) => ticketOf(number)?.state !== 'merged').length <= 1;
  return (
    <section data-testid="tickets-panel-changed-by">
      <PanelHead name={t('panel.changedBy')} beside={added === null ? null : isEachOnce && changed <= added ? t('panel.ofAdded', { t: added, n: changed }) : t('panel.added', { t: added })} />
      {added ? (
        <div aria-hidden className="mb-2 mt-0.5 flex h-2.5 gap-px overflow-hidden rounded-micro bg-[color:var(--ticket-paper-hover)]">
          {by.map(({ number, lines: each }) => <i key={number} className="bg-[color:var(--color-indigo-accent)]" style={{ width: `${(each / Math.max(added, changed)) * 100}%` }} />)}
        </div>
      ) : null}
      <ChangedRows changed={by} titleOf={titleOf} onTicket={onTicket} says={({ lines: each }) => t('picture.lines', { n: each })} said={({ number: later, lines: each }) => ({ later, earlier: told.number, lines: each, of: told })} />
    </section>
  );
}

interface RewriteSaid {
  later: string;
  earlier: string;
  lines: number;
  of: TicketInTime | undefined;
}

/** A ticket a row, with how many lines; those too few for a line in the picture stand back. */
function ChangedRows({ changed, titleOf, onTicket, says, said }: { changed: readonly Changed[]; titleOf: (number: string) => string; onTicket: (number: string) => void; says: (each: Changed) => React.ReactNode; said: (each: Changed) => RewriteSaid }) {
  const t = useTranslations('tickets.relations.picture');
  const sentence = ({ later, earlier, lines, of }: RewriteSaid) => (of?.lines.kind === 'read' ? t('said.line', { a: later, b: earlier, t: of.lines.added, n: lines }) : t('lines', { n: lines }));
  return (
    <ul>
      {changed.map((each) => (
        <li key={each.number}>
          <button type="button" aria-label={`${titleOf(each.number)}. ${sentence(said(each))}`} onClick={() => onTicket(each.number)} className={cn(PANEL_ROW, 'grid grid-cols-[minmax(42px,max-content)_minmax(0,1fr)_auto] gap-2 py-0.75', each.isDrawn ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-quaternary)]')}>
            <span className={cn('tabular-nums', each.isDrawn && TERTIARY)}>{each.number}</span>
            <span className="truncate">{titleOf(each.number)}</span>
            <span className={cn('whitespace-nowrap tabular-nums', each.isDrawn && 'text-[color:var(--color-text-primary)]')}>{says(each)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** What it left and nobody settled, by who can. */
function Left({ left }: { left: readonly LeftInTicket[] }) {
  const all = useTranslations('tickets');
  const nameOf = (who: WhoSettles) => (who === 'another-computer' ? all(`settledBy.${who}`) : all(`relations.panel.${who === 'person' ? 'forPersonTitle' : 'forAgentTitle'}`));
  const open = left.filter(({ settled }) => settled === null);
  if (open.length === 0) return null;
  return (
    <section data-testid="tickets-panel-left">
      <PanelHead name={all('history.left', { count: open.length })} />
      {SETTLERS.map((who) => {
        const lines = open.filter(({ settledBy }) => settledBy === who);
        if (lines.length === 0) return null;
        return (
          <div key={who ?? 'nobody'}>
            {who ? <p className={cn('mt-0.5 flex items-center gap-2 text-body leading-body', TERTIARY)}><PersonTab isPerson={who === 'person'} />{nameOf(who)}</p> : null}
            <ul className="mb-2 mt-0.5 pl-4 text-body leading-body">
              {lines.map(({ line, text }) => <li key={line} title={text} className="line-clamp-2 break-keep py-px"><AuthoredText text={text} codeClassName="font-mono text-code" /></li>)}
            </ul>
          </div>
        );
      })}
    </section>
  );
}

/** So many letters of a path fit beside its count. */
const PATH_LETTERS = 36;
/** A path, or of a long one its last two parts, which tell it from its neighbours. */
export const lastParts = (path: string): string => {
  const parts = path.split('/').filter(Boolean);
  return path.length > PATH_LETTERS && parts.length > 2 ? `…/${parts.slice(-2).join('/')}` : path;
};

function PlacesChanged({ ticket: { changes }, words }: { ticket: OpenedTicket; words: TicketWords }) {
  const all = useTranslations('tickets');
  const [isWhole, setWhole] = useState(false);
  if (changes.kind !== 'read') return null;
  const places = changes.places.filter(({ files }) => files.length > 0).toSorted((one, other) => other.files.length - one.files.length);
  if (places.length === 0) return null;
  return (
    <section data-testid="tickets-panel-places">
      <PanelHead name={all('placesChanged')} beside={changes.outside ? all('row.outside', { count: changes.outside }) : null} />
      <ul>
        {(isWhole ? places : places.slice(0, PLACES_AT_FIRST)).map(({ of: { place }, files }) => {
          const name = words.place(place);
          const isPath = place.kind === 'path' || (place.kind === 'folder' && place.folder !== '');
          return (
            <li key={`${place.kind} ${name}`} className="flex items-baseline justify-between gap-3 py-0.5 text-body leading-body">
              <span title={name} className={cn('min-w-0 truncate text-[color:var(--color-text-secondary)]', isPath && 'font-mono text-code leading-code')}>{isPath ? lastParts(name) : name}</span>
              <span className={cn('flex-none tabular-nums', TERTIARY)}>{all('files', { count: files.length })}</span>
            </li>
          );
        })}
      </ul>
      {places.length > PLACES_AT_FIRST ? <TextPress aria-expanded={isWhole} className="mt-0.5" onClick={() => setWhole(!isWhole)}>{isWhole ? all('whyLess') : all('whyMore', { count: places.length - PLACES_AT_FIRST })}</TextPress> : null}
    </section>
  );
}
