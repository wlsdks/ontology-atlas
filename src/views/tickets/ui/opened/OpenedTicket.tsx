import { useState } from 'react';
import { useTranslations } from 'use-intl';

import type { OpenedTicket as Ticket, TicketState } from '@/shared/contract/tickets';
import { cn } from '@/shared/lib/cn';
import { buttonVariants } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';

import type { Question } from '../../model/task-asks';
import { isWorkedOn } from '@/shared/lib/tickets/ticket-standing';
import type { StepOfTicket } from '../../model/steps-of-ticket';
import { filesOf } from '../../model/ticket-parts';
import type { TicketsRead } from '../../model/use-is-there';
import { useStepsOfTicket } from '../../model/use-steps-of-ticket';
import type { TicketWords } from '../use-ticket-words';
import { ActivityStrip } from './ActivityStrip';
import { BelowTicket, WhatIsLeft } from './BelowTicket';
import { ChecksSinceEdit } from './ChecksSinceEdit';
import { TicketHead } from './OpenedHead';
import { Gone, type AloneProps } from './StubAlone';
import { TicketHistory } from './TicketHistory';
import { TicketPaper } from './TicketPaper';
import { TicketQuestion } from './TicketQuestion';
import { TicketTabs } from './TicketTabs';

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

/** The head of a ticket that somebody took, with its one press. */
function TakenHead({ ticket, opensGit, steps, words }: { ticket: Ticket; opensGit: boolean; steps: readonly StepOfTicket[]; words: TicketWords }) {
  const t = useTranslations('tickets');
  const { row, commits } = ticket;
  // Merged: the bare classes hold the transparent edge of every button too, and that one wins.
  const link = cn(buttonVariants({ variant: 'outline', size: 'sm' }));
  const action =
    opensGit && row.state === 'merged' && commits.landed ? <Link to="/$locale/git/" search={{ commit: commits.landed }} data-testid="ticket-see-changes" className={link}>{t('seeChanges')}</Link>
    : row.task ? <Link to="/$locale/work-status/" search={{ task: row.task }} data-testid="ticket-open-in-work" className={link}>{t('openInWork')}</Link>
    : null;
  return <TicketHead ticket={ticket} steps={steps} words={words} action={action} />;
}

interface OpenedTicketProps extends AloneProps {
  /** Whether Git shows the repository of this ticket; otherwise its commits are words alone. */
  opensGit: boolean;
  list: TicketsRead;
  question: Question | null;
  onSeeAll: (about: string) => void;
  onSeeLine: (line: string) => void;
  onOpen: (number: string) => void;
  onAgain: (asked: string) => void;
}

/** One ticket that somebody took: what its agent does now or waits for, and under it the plan and what came of it, the last quarter of an hour, and all that happened. */
export function OpenedTicket({ opensGit, list, question, onSeeAll, onSeeLine, onOpen, onAgain, ...alone }: OpenedTicketProps) {
  const { ticket, root, words } = alone;
  const { row } = ticket;
  const isTearing = useTears(row.state);
  const { steps, told } = useStepsOfTicket(ticket.sessionPlace, isWorkedOn(row) && row.agentNow === 'works');
  const files = filesOf(ticket);
  return (
    <>
      <TakenHead ticket={ticket} opensGit={opensGit} words={words} steps={steps} />
      {question ? <TicketQuestion key={question.ask} row={row} question={question} /> : null}
      <TicketTabs
        root={root}
        plan={
          <>
            {row.state === 'gone' ? <Gone {...alone} onAgain={onAgain} /> : <TicketPaper ticket={ticket} isTearing={isTearing} words={words} />}
            {told === 'told' ? <ChecksSinceEdit files={files} steps={steps} /> : null}
            <WhatIsLeft ticket={ticket} list={list} root={root} onSeeAll={onSeeAll} onOpen={onOpen} />
            <BelowTicket ticket={ticket} root={root} words={words} onSeeLine={onSeeLine} />
          </>
        }
        activity={told === 'not-told' ? null : <ActivityStrip steps={steps} files={files} isRead={told === 'told'} />}
        history={<TicketHistory ticket={ticket} opensGit={opensGit} words={words} />}
      />
    </>
  );
}
