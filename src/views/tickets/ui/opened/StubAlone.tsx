import { useState } from 'react';
import { useTranslations } from 'use-intl';

import type { OpenedTicket } from '@/shared/contract/tickets';
import { shellWord } from '@/shared/lib/shell-word';
import { ticketToStart } from '@/shared/lib/started-work/ticket-to-start';
import { removeTicket } from '@/shared/lib/tickets/ticket-acts';
import { Button, buttonVariants } from '@/shared/ui';
import { LoneStub } from '@/shared/ui/paper-ticket/paper-ticket';
import { Link } from '@/shared/ui/routing/link';
import { useToast } from '@/shared/ui/toast/toast';

import { CopyLine } from '../CopyLine';
import type { TicketWords } from '../use-ticket-words';
import { TicketHead } from './OpenedHead';
import { SetOnStub } from './SetOnStub';

const VACANT = 'px-7 py-6';
const VACANT_TITLE = 'text-title leading-title font-[var(--font-weight-emphasis)]';
const SAYS = 'mt-1 max-w-[38.75rem] text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]';

export interface AloneProps {
  ticket: OpenedTicket;
  root: string;
  words: TicketWords;
  onRemoved: () => void;
  onPutBack: (number: string) => void;
}

/** A ticket goes without a question, so its Undo stays longer than another notice's. News waits behind it, so no longer than this. */
const PUT_BACK_STAYS_MS = 30_000;

/** Takes the ticket away at a press, and offers to put it back for as long as the notice stands. */
function useRemoving({ ticket: { row }, root, onRemoved, onPutBack }: AloneProps) {
  const t = useTranslations('tickets.remove');
  const toast = useToast();
  const [isRemoving, setRemoving] = useState(false);
  const putBack = async () => {
    if (await removeTicket(root, row.number, 'put-back')) onPutBack(row.number);
    else toast.show(t('notPutBack', { ticket: row.number }), 'error');
  };
  const remove = async () => {
    setRemoving(true);
    const went = await removeTicket(root, row.number, 'remove');
    setRemoving(false);
    if (!went) {
      toast.show(t('failed', { ticket: row.number }), 'error');
      return;
    }
    toast.show(t('removed', { ticket: row.number }), 'info', { label: t('undo'), onClick: () => void putBack(), undoes: true }, { stayMs: PUT_BACK_STAYS_MS });
    onRemoved();
  };
  return { isRemoving, remove: () => void remove() };
}

/** A ticket that is written and waits for an agent. */
export function NotTaken(props: AloneProps) {
  const { ticket, root, words } = props;
  const t = useTranslations('tickets');
  const { isRemoving, remove } = useRemoving(props);
  const { row } = ticket;
  return (
    <>
      <TicketHead ticket={ticket} words={words} action={<Button size="sm" variant="ghost" data-testid="ticket-remove" busy={isRemoving} busyLabel={t('remove.doing')} onClick={remove} className="text-[color:var(--color-text-secondary)]">{t('remove.press')}</Button>} />
      <LoneStub
        testId="ticket-not-taken"
        className="mt-4.5"
        stub={
          <div className="px-6 pb-5.5 pt-4.5">
            <h3 className="flex items-baseline gap-2 text-body-lg leading-body-lg font-[var(--font-weight-emphasis)]">{t('writtenDown')}<span className="text-body font-normal tabular-nums text-[color:var(--color-text-tertiary)]">{words.clock(row.writtenAt)}</span></h3>
            <SetOnStub ticket={ticket} words={words} />
            <p className="mt-3 text-body leading-body text-[color:var(--color-text-tertiary)]">{t('writtenLater')}</p>
          </div>
        }
      >
        <div className={`${VACANT} w-full`}>
          <h3 className={VACANT_TITLE}>{t('notTaken.title')}</h3>
          <Link to="/$locale/work-status/" search={{ task: 'new' }} data-testid="ticket-start" onClick={() => ticketToStart.press({ number: row.number, title: row.title, repository: root })} className={buttonVariants({ variant: 'primary', size: 'sm', className: 'mt-4' })}>{t('notTaken.start')}</Link>
          <p className="mt-5 max-w-[38.75rem] text-body leading-body text-[color:var(--color-text-tertiary)]">{t('notTaken.say')}</p>
          <CopyLine text={t('notTaken.words', { ticket: row.number })} className="mt-2 max-w-[35rem]" />
        </div>
      </LoneStub>
    </>
  );
}

/** A ticket whose branch the repository no longer has, and that nothing says was merged. */
export function Gone({ onAgain, ...props }: AloneProps & { onAgain: (asked: string) => void }) {
  const { ticket, words } = props;
  const t = useTranslations('tickets');
  const { isRemoving, remove } = useRemoving(props);
  const { row, asked, commits } = ticket;
  const branch = row.branch;
  return (
      <LoneStub
        testId="ticket-gone"
        className="mt-4.5"
        stub={
          <div className="px-6 pb-5.5 pt-4.5">
            <h3 className="flex items-baseline gap-2 text-body-lg leading-body-lg font-[var(--font-weight-emphasis)]">{t('set')}<span className="text-body font-normal tabular-nums text-[color:var(--color-text-tertiary)]">{row.beganAt && words.clock(row.beganAt)}</span></h3>
            <SetOnStub ticket={ticket} words={words} />
          </div>
        }
      >
        <div className={`${VACANT} flex w-full flex-1 flex-col`}>
          <h3 className={VACANT_TITLE}>{t('gone.title')}</h3>
          <p className={SAYS}>{branch ? t.rich('gone.why', { branch: () => <span className="break-all font-mono text-body">{branch}</span> }) : t('gone.whyNoBranch')}</p>
          <div className="mt-4 flex gap-2">
            <Button size="sm" variant="outline" data-testid="ticket-again" onClick={() => onAgain(asked)}>{t('gone.again')}</Button>
            <Button size="sm" variant="ghost" data-testid="ticket-remove" busy={isRemoving} busyLabel={t('remove.doing')} onClick={remove} className="text-[color:var(--color-text-secondary)]">{t('gone.remove')}</Button>
          </div>
          {branch && commits.newest && commits.newestAt ? (
            <div className="mt-auto pt-7">
              <p className="mb-2 max-w-[38.75rem] text-body leading-body text-[color:var(--color-text-tertiary)]">{t('gone.commit', { time: words.clock(commits.newestAt) })}</p>
              <CopyLine isCommand text={`git branch ${shellWord(branch)} ${shellWord(commits.newest.slice(0, 12))}`} className="max-w-[38.75rem]" />
            </div>
          ) : null}
        </div>
      </LoneStub>
  );
}
