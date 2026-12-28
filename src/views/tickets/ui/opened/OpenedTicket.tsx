import { useState } from 'react';
import { useTranslations } from 'use-intl';

import type { OpenedTicket as Ticket, TicketState } from '@/shared/contract/tickets';
import { cn } from '@/shared/lib/cn';
import { buttonVariants } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';

import type { Question } from '../../model/task-asks';
import type { TicketWords } from '../use-ticket-words';
import { OpenedHead } from './OpenedHead';
import { TicketHalves } from './TicketHalves';
import { TicketQuestion } from './TicketQuestion';

/** Whether the ticket was seen to merge while it stood here: never as it opens, however it was before. */
function useTears(state: TicketState): boolean {
  const [seen, setSeen] = useState({ state, tears: false });
  if (seen.state !== state) {
    const tears = state === 'merged';
    setSeen({ state, tears });
    return tears;
  }
  return seen.tears;
}

/** One ticket that somebody took: the question its agent waits with, and its two halves. */
export function OpenedTicket({ ticket, question, words }: { ticket: Ticket; question: Question | null; words: TicketWords }) {
  const t = useTranslations('tickets');
  const { row, asked, askedIs, commits } = ticket;
  const isTearing = useTears(row.state);
  // Merged: the bare classes hold the transparent edge of every button too, and that one wins.
  const link = cn(buttonVariants({ variant: 'outline', size: 'sm' }));
  const action =
    row.state === 'merged' && commits.landed ? <Link to="/$locale/git/" search={{ commit: commits.landed }} data-testid="ticket-see-changes" className={link}>{t('seeChanges')}</Link>
    : row.task ? <Link to="/$locale/work-status/" search={{ task: row.task }} data-testid="ticket-open-in-work" className={link}>{t('openInWork')}</Link>
    : null;
  return (
    <>
      <OpenedHead title={row.title} asked={asked} whose={t(`whose.${askedIs}`)} action={action} />
      {question ? <TicketQuestion key={question.ask} row={row} question={question} words={words} /> : null}
      <TicketHalves ticket={ticket} isTearing={isTearing} words={words} />
    </>
  );
}
