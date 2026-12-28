import { useId, useState } from 'react';
import { useTranslations } from 'use-intl';

import type { TicketRow } from '@/shared/contract/tickets';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { Button, buttonVariants, Textarea } from '@/shared/ui';
import { AuthoredText } from '@/shared/ui/authored-text/authored-text';
import { Link } from '@/shared/ui/routing/link';

import type { Question } from '../../model/task-asks';
import { answerQuestion } from '../../model/use-task-asks';
import type { TicketWords } from '../use-ticket-words';

/** What the ticket's agent asks, and the answers to it. A request that is more than one choice is answered in Work. */
export function TicketQuestion({ row, question, words }: { row: TicketRow; question: Question; words: TicketWords }) {
  const t = useTranslations('tickets.question');
  const titleId = useId();
  const [draft, setDraft] = useArrivalMemory<string>(`tickets:answer:${question.ask}`, '', (value) => value.trim() !== '');
  const [isAsked, setAsked] = useState(false);
  // Words from before stand there again; only a press takes the focus into them.
  const isWriting = isAsked || draft.trim() !== '';
  const [sending, setSending] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const send = async (answer: string) => {
    setSending(answer);
    const went = await answerQuestion(question.ask, answer);
    setFailed(went === 'failed');
    if (went !== 'failed') {
      setDraft('');
      setAsked(false);
    }
    // The question leaves with the next word of the stream; until then its buttons stay busy.
    if (went === 'failed') setSending(null);
  };
  return (
    <section aria-labelledby={titleId} data-testid="ticket-question" className="mt-4.5 rounded-panel bg-[color:var(--color-overlay-2)] px-6 pb-6 pt-5">
      <div className="flex items-center gap-3">
        <svg aria-hidden width="20" height="20" viewBox="0 0 14 14" fill="none" strokeLinecap="round" className="flex-none self-start mt-1">
          <circle cx="7" cy="7" r="6.5" className="fill-[color:var(--color-status-warning)]" />
          <path d="M5.2 5.5c0-1.1.8-1.8 1.8-1.8s1.8.7 1.8 1.7c0 1.3-1.8 1.3-1.8 2.6" strokeWidth="1.4" className="stroke-[color:var(--color-text-on-accent)]" />
          <circle cx="7" cy="10.2" r=".95" className="fill-[color:var(--color-text-on-accent)]" />
        </svg>
        <h3 id={titleId} className="min-w-0 break-words text-display leading-display font-[var(--font-weight-emphasis)]">
          {question.text ? <AuthoredText text={question.text} codeClassName="font-mono text-title" /> : t(`wants.${question.kind === 'choice' ? 'choice' : question.wants}`)}
        </h3>
        {row.waitingSinceAt ? <span className="flex-none text-body-lg leading-body-lg tabular-nums text-[color:var(--color-text-tertiary)]">{t('waiting', { time: words.span(row.waitingSinceAt) })}</span> : null}
        {question.kind === 'choice' && !isWriting ? <Button size="sm" variant="ghost" className="ml-auto text-[color:var(--color-text-secondary)]" onClick={() => setAsked(true)}>{t('inWords')}</Button> : null}
      </div>
      {question.kind === 'in-work' ? (
        <p className="mt-3.5 pl-8 text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">
          {t('answeredInWork')} <Link to="/$locale/work-status/" search={{ task: row.task! }} className={buttonVariants({ variant: 'fill', size: 'sm', className: 'ml-3' })}>{t('toWork')}</Link>
        </p>
      ) : (
        <ul className="mt-4.5 grid gap-3 @min-[52rem]/ticket:grid-cols-2">
          {question.options.map(({ label, description }) => (
            <li key={label} className="flex min-w-0 flex-wrap items-center justify-between gap-x-4.5 gap-y-3 rounded-card bg-[color:var(--color-overlay-2)] py-3.5 pl-4.5 pr-3.5">
              {description ? <span className="min-w-0 flex-1 basis-44 break-words text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">{description}</span> : null}
              <Button variant="fill" size="sm" className="h-auto min-h-9 max-w-full whitespace-normal py-1.5 text-left text-body-lg leading-body-lg" busy={sending === label} busyLabel={t('sending')} disabled={sending !== null && sending !== label} onClick={() => void send(label)}><span className="min-w-0 [overflow-wrap:anywhere]">{label}</span></Button>
            </li>
          ))}
        </ul>
      )}
      {isWriting ? (
        <form
          className="mt-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (draft.trim()) void send(draft.trim());
          }}
        >
          <Textarea aria-label={t('inWords')} autoFocus={isAsked} autoGrow maxRows={6} rows={2} value={draft} onChange={(event) => setDraft(event.target.value)} />
          <div className="mt-2 flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => { setAsked(false); setDraft(''); }}>{t('cancel')}</Button>
            <Button type="submit" size="sm" disabled={!draft.trim()} busy={sending !== null && sending === draft.trim()} busyLabel={t('sending')}>{t('send')}</Button>
          </div>
        </form>
      ) : null}
      {failed ? <p role="alert" className="mt-3 text-body leading-body text-[color:var(--color-danger-text)]">{t('failed')}</p> : null}
    </section>
  );
}
