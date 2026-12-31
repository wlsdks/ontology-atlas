import { useId, useState, type FormEvent } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { writeTicket } from '@/shared/lib/tickets/ticket-acts';
import { Button, Textarea } from '@/shared/ui';
import { LoneStub } from '@/shared/ui/paper-ticket/paper-ticket';

import { charactersOver, MOST_CHARACTERS } from '../../model/asked-length';
import { SetOnStub } from '../opened/SetOnStub';
import { OpenedHead } from '../opened/OpenedHead';
import type { TicketWords } from '../use-ticket-words';

const OF_BRANCH = { without: 'newTicket.of', has: 'newTicket.hasOne', gone: 'newTicket.noWork' } as const;

/** The branch a ticket is written for: the folder of its work, or why it can have none by now. */
export type BranchOfNew = { name: string } & ({ is: 'without'; folder: string } | { is: 'has'; ticket: string } | { is: 'gone' });

/** Written in one sentence; the agent that takes it, or that works on `of` already, writes the rest. */
export function NewTicket({ root, of, onOpen, draft, onDraft, onMade, onCancel, words }: { root: string; of?: BranchOfNew; onOpen: (number: string) => void; draft: string; onDraft: (draft: string) => void; onMade: (number: string) => void; onCancel: () => void; words: TicketWords }) {
  const t = useTranslations('tickets');
  const title = t(of ? 'newTicket.titleOf' : 'newTicket.title');
  const hintId = useId();
  const [isMaking, setMaking] = useState(false);
  const [hasFailed, setFailed] = useState(false);
  const asked = draft.trim();
  const over = charactersOver(draft);
  const isTooLate = of !== undefined && of.is !== 'without';
  const canMake = asked !== '' && over <= 0 && !isTooLate;
  const make = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!canMake || isMaking) return;
    setMaking(true);
    const made = await writeTicket(root, asked, { worktree: of?.is === 'without' ? of.folder : null });
    setMaking(false);
    setFailed(made === null);
    if (made) onMade(made.number);
  };
  return (
    <>
      <OpenedHead title={title} />
      <LoneStub
        testId="ticket-new"
        className="mt-4.5 [--ticket-stub-w:min(680px,62%)]"
        stub={
          <form className="px-6 pb-5.5 pt-4.5" onSubmit={(event) => void make(event)}>
            {of ? <p role={isTooLate ? 'alert' : undefined} data-testid="ticket-new-of" className={cn('mb-2.5 text-body leading-body', isTooLate ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}>{t.rich(OF_BRANCH[of.is], { ticket: of.is === 'has' ? of.ticket : '', branch: () => <span className="break-all font-mono">{of.name}</span> })}</p> : null}
            <Textarea
              aria-label={title}
              aria-describedby={hintId}
              data-testid="ticket-new-asked"
              autoFocus
              autoGrow
              size="lg"
              rows={4}
              maxRows={12}
              value={draft}
              onChange={(event) => onDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !isImeComposing(event) && (event.metaKey || event.ctrlKey)) void make(event);
              }}
            />
            <p id={hintId} role={over > 0 ? 'alert' : undefined} className={`mt-2.5 mb-3 text-body leading-body ${over > 0 ? 'text-[color:var(--color-danger-text)]' : 'text-[color:var(--color-text-tertiary)]'}`}>
              {over > 0 ? t('newTicket.over', { most: MOST_CHARACTERS, over }) : t(of ? 'newTicket.hintOf' : 'newTicket.hint')}
            </p>
            <SetOnStub words={words} />
            {hasFailed ? <p role="alert" className="text-body leading-body text-[color:var(--color-danger-text)]">{t('newTicket.failed')}</p> : null}
            <div className="mt-2.5 flex justify-end gap-2">
              <Button variant="ghost" onClick={onCancel}>{t('newTicket.cancel')}</Button>
              {of?.is === 'has' ? <Button variant="outline" data-testid="ticket-new-open-it" onClick={() => onOpen(of.ticket)}>{t('newTicket.openIt', { ticket: of.ticket })}</Button> : null}
              <Button type="submit" data-testid="ticket-new-make" disabled={!canMake} busy={isMaking} busyLabel={t('making')}>{t('make')}</Button>
            </div>
          </form>
        }
      >
        <p className="m-auto max-w-60 whitespace-pre-line px-4 text-center text-body leading-body text-[color:var(--color-text-tertiary)]">{t('newTicket.later')}</p>
      </LoneStub>
    </>
  );
}
