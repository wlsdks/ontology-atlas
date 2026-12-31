import { useState } from 'react';
import { useTranslations } from 'use-intl';

import type { LeftInTicket, LineEnds, OpenedTicket } from '@/shared/contract/tickets';
import { cn } from '@/shared/lib/cn';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { settleLines, writeTicket } from '@/shared/lib/tickets/ticket-acts';
import { Button } from '@/shared/ui';
import { TextPress } from '@/shared/ui/controls/text-press';

import { leftLines, type OpenLeft } from '../../model/left-lines';
import { lineKeyOf } from '@/shared/lib/tickets/relations/place-key';
import { useFollowTicket } from '../../model/use-follow-ticket';
import { useIsThere, type TicketsRead } from '../../model/use-is-there';
import { ByAgent } from '../TicketMarks';
import { useRelationWords } from '@/shared/lib/tickets/relations/use-relation-words';
import type { TicketWords } from '../use-ticket-words';
import { LinkedTickets } from './LinkedTickets';
import { Authored, LINES_AT_FIRST, Part, Rest, RULE, TERTIARY } from './TicketPart';

/** The lines a ticket left, those nobody settled first. */
const leftOf = (ticket: OpenedTicket, list: TicketsRead) => leftLines(ticket.row.number, ticket.left, list.keeps.groups);

interface LeftProps {
  ticket: OpenedTicket;
  list: TicketsRead;
  root: string;
  onSeeAll: (about: string) => void;
  onOpen: (number: string) => void;
}

/** What the ticket left, each line with what the person can make of it. */
export function WhatIsLeft({ ticket, list, root, onSeeAll, onOpen }: LeftProps) {
  const t = useTranslations('tickets');
  const focus = useFocusIntent();
  // Its line stands elsewhere once it is settled or taken back, and the focus goes along.
  const follow = (key: string) => focus.focus(key);
  const { open, settled } = leftOf(ticket, list);
  if (open.length + settled.length === 0) return null;
  return (
    <div className="mt-7">
      <Part id="ticket-left" title={t('left')} count={open.length}>
        <ul data-testid="ticket-left">
          {open.map((line) => <OpenLine key={line.line} ticket={ticket.row.number} line={line} root={root} onSeeAll={onSeeAll} pressRef={focus.target(`open ${line.line}`)} onSettled={() => follow(`settled ${line.line}`)} />)}
          {settled.map((line) => <SettledLine key={line.line} ticket={ticket.row.number} line={line} list={list} root={root} onOpen={onOpen} pressRef={focus.target(`settled ${line.line}`)} onTakenBack={() => follow(`open ${line.line}`)} />)}
        </ul>
      </Part>
    </div>
  );
}

/** What was done and why, what Relations showed that it is to settle, and the tickets it is linked with. */
export function BelowTicket({ ticket, root, words, onSeeLine }: { ticket: OpenedTicket; root: string; words: TicketWords; onSeeLine: (line: string) => void }) {
  const follow = useFollowTicket(ticket.row.number);
  const hasWhy = ticket.did.length + ticket.decided.length + ticket.found.length > 0;
  return (
    <div className="mt-7 grid gap-y-7 empty:hidden">
      {hasWhy ? <Why ticket={ticket} words={words} /> : null}
      {ticket.settles ? <Settles line={ticket.settles} words={words} onOpen={follow} onSeeLine={onSeeLine} /> : null}
      <LinkedTickets ticket={ticket} root={root} />
    </div>
  );
}

type PressRef = (element: HTMLElement | null) => void;

function OpenLine({ ticket, line, root, onSeeAll, pressRef, onSettled }: { ticket: string; line: OpenLeft; root: string; onSeeAll: (about: string) => void; pressRef: PressRef; onSettled: () => void }) {
  const t = useTranslations('tickets');
  const [doing, setDoing] = useState<'settle' | 'write' | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const at = [{ ticket, line: line.line }];
  const press = async (act: 'settle' | 'write') => {
    setDoing(act);
    setFailure(null);
    const written = act === 'write' ? await writeTicket(root, line.text, { from: at }) : null;
    const standing = act === 'write' ? (written && written.notSettled.length) : await settleLines(root, at, 'not-needed');
    if (standing !== 0) {
      setDoing(null);
      setFailure(written ? t('writtenOnly', { ticket: written.number }) : t('leftFailed'));
      return;
    }
    // The line leaves with the ticket's next read, and stays busy until then.
    onSettled();
  };
  return (
    <li data-testid={`ticket-left-${line.line}`} className={cn('flex min-h-11.5 flex-wrap items-center gap-x-3.5 gap-y-1 py-1.75 text-body-lg leading-body-lg', RULE)}>
      <div className="min-w-0 flex-1 basis-60 break-words">
        <Authored text={line.text} /><ByAgent agent={line.by} />
        {line.alsoLeftBy > 0 ? <span className={cn('block text-body leading-body', TERTIARY)}>{t('alsoLeftBy', { count: line.alsoLeftBy })}</span> : null}
        {failure ? <span role="alert" className="block text-body leading-body text-[color:var(--color-danger-text)]">{failure}</span> : null}
      </div>
      {line.settledBy ? <span className={cn('flex-none text-body leading-body', TERTIARY)}>{t(`settledBy.${line.settledBy}`)}</span> : null}
      <div className="flex min-w-44 items-center justify-end gap-1">
        {line.again ? (
          <Button size="xs" variant="fill" data-testid={`ticket-left-see-all-${line.line}`} onClick={() => onSeeAll(line.again!.about)}>{t('seeAll', { count: line.again.tickets })}</Button>
        ) : (
          <>
            <Button ref={pressRef} size="xs" variant="ghost" busy={doing === 'settle'} busyLabel={t('removing')} disabled={doing === 'write'} onClick={() => void press('settle')} className="text-[color:var(--color-text-secondary)]">{t('notNeeded')}</Button>
            <Button size="xs" variant="fill" busy={doing === 'write'} busyLabel={t('making')} disabled={doing === 'settle'} onClick={() => void press('write')}>{t('make')}</Button>
          </>
        )}
      </div>
    </li>
  );
}

function SettledLine({ ticket, line, list, root, onOpen, pressRef, onTakenBack }: { ticket: string; line: LeftInTicket; list: TicketsRead; root: string; onOpen: (number: string) => void; pressRef: PressRef; onTakenBack: () => void }) {
  const t = useTranslations('tickets');
  const [isUndoing, setUndoing] = useState(false);
  const [hasFailed, setFailed] = useState(false);
  const became = line.settled?.kind === 'by-ticket' ? line.settled.ticket : null;
  const isThere = useIsThere(root, became, list);
  const undo = async () => {
    setUndoing(true);
    setFailed(false);
    if ((await settleLines(root, [{ ticket, line: line.line }], 'undo')) === 0) {
      onTakenBack();
      return;
    }
    setUndoing(false);
    setFailed(true);
  };
  return (
    <li data-testid={`ticket-settled-${line.line}`} className={cn('flex items-baseline gap-3.5 py-2.5 text-body leading-body', TERTIARY, RULE)}>
      {became && isThere ? <TextPress onClick={() => onOpen(became)}>{t('became', { ticket: became })}</TextPress> : <span className="flex-none">{became ? t('became', { ticket: became }) : t('saidNotNeeded')}</span>}
      <span className="min-w-0 flex-1 break-words">
        <Authored text={line.text} /><ByAgent agent={line.by} />
        {hasFailed ? <span role="alert" className="block text-[color:var(--color-danger-text)]">{t('leftFailed')}</span> : null}
      </span>
      <TextPress ref={pressRef} busy={isUndoing} onClick={() => void undo()}>{t('undo')}</TextPress>
    </li>
  );
}

function Why({ ticket: { row, did, decided, found }, words }: { ticket: OpenedTicket; words: TicketWords }) {
  const t = useTranslations('tickets');
  const [shownOf, setShownOf] = useState<string | null>(null);
  const isWhole = shownOf === row.number;
  const lines = [
    ...did.map(({ by, text }) => ({ kind: 'did' as const, by, text, at: null })),
    ...decided.map(({ by, text }) => ({ kind: 'decided' as const, by, text, at: null })),
    ...found.map(({ by, text, foundAt }) => ({ kind: 'found' as const, by, text, at: foundAt })),
  ];
  return (
    <Part id="ticket-why" title={t(did.length > 0 ? 'didAndWhy' : 'why')}>
      <ul data-testid="ticket-why">
        {(isWhole ? lines : lines.slice(0, LINES_AT_FIRST)).map(({ kind, by, text, at }, index) => (
          <li key={`${index} ${text}`} className={cn('grid grid-cols-[3.75rem_minmax(0,1fr)_auto] gap-x-1 pb-3 pt-2.75 text-body-lg leading-body-lg', RULE)}>
            <span className={cn('text-body', TERTIARY)}>{t(kind)}</span>
            <span className="break-words"><Authored text={text} /><ByAgent agent={by} /></span>
            <span className={cn('pl-3 text-body tabular-nums', TERTIARY)}>{at ? words.clock(at) : null}</span>
          </li>
        ))}
      </ul>
      <Rest of={lines} isWhole={isWhole} onPress={() => setShownOf(isWhole ? null : row.number)} />
    </Part>
  );
}

/** The two places other tickets often changed together, which this one is to settle. */
function Settles({ line, words, onOpen, onSeeLine }: { line: LineEnds; words: TicketWords; onOpen: (number: string) => void; onSeeLine: (line: string) => void }) {
  const t = useTranslations('tickets.settles');
  const names = useRelationWords(words.place, null);
  return (
    <Part id="ticket-settles" title={t('title')}>
      <p data-testid="ticket-settles" className={cn('break-words pb-3 pt-2.75 text-body-lg leading-body-lg', RULE)}>
        {t('said', { a: names.inSentence(line.from), b: names.inSentence(line.to) })}
        <TextPress className="ml-3" onClick={() => onSeeLine(lineKeyOf(line))}>{t('show')}</TextPress>
      </p>
      {line.seenIn.length > 0 ? (
        <p data-testid="ticket-seen-in" className={cn('flex flex-wrap items-baseline gap-x-2.5 gap-y-1 pb-3 text-body leading-body tabular-nums', TERTIARY)}>
          <span>{t('seenIn')}</span>
          {line.seenIn.map(({ number, isThere }) => <span key={number} data-linked={number}>{isThere ? <TextPress className="tabular-nums" onClick={() => onOpen(number)}>{number}</TextPress> : number}</span>)}
        </p>
      ) : null}
    </Part>
  );
}
