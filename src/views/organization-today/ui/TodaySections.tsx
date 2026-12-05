import { FileText, Inbox, TriangleAlert } from 'lucide-react';

import { cn } from '@/shared/lib/cn';
import type { OrganizationToday } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { controlClass } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { StepMark } from '@/widgets/organization-claim';

import { newRows, nextDays, partiesOf } from '../model/today-layout';
import { PromiseMark } from './PromisesSection';
import { ROW, RowItem, RowList, SectionHeading, TWO_LINES } from './today-parts';
import type { TodayWords } from './today-words';

/**
 * What arrived in the last seven days: at most six answers as the crate chose and grouped them, each
 * with its step; the document's title on the first row of its group. The heading counts every
 * answer that arrived and says the window in words.
 */
export function NewSection({ today, words }: { today: OrganizationToday; words: TodayWords }) {
  const rows = newRows(today.new.answers);
  if (today.new.total === 0) return null;
  return (
    <section aria-labelledby="today-new" data-testid="today-new" className="flex min-w-0 flex-col">
      <SectionHeading
        id="today-new"
        title={words.t('today.new.title')}
        count={today.new.total}
        aside={(
          <span className="tabular-nums">
            {[
              today.new.since ? words.t('today.new.since', { date: words.day(today.new.since) }) : null,
              today.new.total > rows.length ? words.t('today.new.more', { shown: rows.length, total: today.new.total }) : null,
            ].filter(Boolean).join(' · ')}
          </span>
        )}
      />
      <RowList label={words.t('today.new.title')}>
        {rows.map(({ answer, opensGroup }, index) => (
          <RowItem key={`${answer.document.slug}\u0000${answer.says}\u0000${answer.to ?? answer.answer}\u0000${index}`}>
            <Link
              to="/$locale/organization/"
              search={{ document: answer.document.slug, says: answer.says }}
              data-row
              data-testid="today-new-row"
              data-step={answer.step}
              aria-label={`${answer.document.title}, ${words.says(answer.says)}: ${words.answer(answer.says, answer.answer)}`}
              className={cn(ROW, 'h-10 grid-cols-[0.75rem_minmax(0,11rem)_minmax(0,1fr)_minmax(0,4rem)]')}
            >
              <StepMark step={answer.step} />
              <span className={cn(TWO_LINES, 'text-body leading-body text-[color:var(--color-text-secondary)]')}>{opensGroup ? answer.document.title : ''}</span>
              <span className={cn(TWO_LINES, 'text-body leading-body')}>
                <span className="text-[color:var(--color-text-tertiary)]">{words.says(answer.says)} </span>
                <span className="text-[color:var(--color-text-primary)]">{words.answer(answer.says, answer.answer)}</span>
              </span>
              <span className="text-right text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">{words.day(answer.arrived)}</span>
            </Link>
          </RowItem>
        ))}
      </RowList>
    </section>
  );
}

/**
 * At most four questions to ask, each whole (a question is a sentence, so its row grows with it),
 * with whom to ask ("me" for the person's own seat) and the mark when it sits on something that
 * might break; under them one line: the total and the count per seat, each seat opening
 * Organization's "Before a meeting" with that seat. Never a headline number.
 */
export function AskSection({ today, words, questionsShown = true }: {
  today: OrganizationToday;
  words: TodayWords;
  /** A calm day keeps only the line of seats under the heading. */
  questionsShown?: boolean;
}) {
  const { questions, total, bySeat } = today.toAsk;
  if (total === 0) return null;
  const link = cn(controlClass({ shape: 'link', size: 'sm', tone: 'secondary', hoverInk: 'strong' }), 'tabular-nums');
  return (
    <section aria-labelledby="today-ask" data-testid="today-ask" className="flex min-w-0 flex-col">
      <SectionHeading id="today-ask" title={words.t('today.ask.title')} />
      {questionsShown ? (
        <RowList label={words.t('today.ask.title')}>
          {questions.map((question, index) => (
            <RowItem key={`${question.document.slug}\u0000${index}`}>
              <Link
                to="/$locale/organization/"
                search={{ document: question.document.slug }}
                data-row
                data-testid="today-ask-row"
                data-on-risk={question.onRisk || undefined}
                  className={cn(ROW, 'min-h-12 grid-cols-[minmax(0,1fr)_minmax(0,8rem)_0.75rem] py-2')}
              >
                <span className="min-w-0 break-words text-body leading-body text-[color:var(--color-text-primary)]">{question.text}</span>
                <span className={cn(TWO_LINES, 'text-label leading-label text-[color:var(--color-text-secondary)]')}>{question.mine ? words.t('today.promises.me') : question.ask?.title ?? ''}</span>
                {question.onRisk ? (
                  <span role="img" aria-label={words.t('today.ask.onRisk')} title={words.t('today.ask.onRisk')} className="text-[color:var(--color-text-tertiary)]">
                    <TriangleAlert size={ICON_SIZE.sm} aria-hidden />
                  </span>
                ) : <span />}
              </Link>
            </RowItem>
          ))}
        </RowList>
      ) : null}
      <p data-testid="today-ask-seats" className={cn('flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-label leading-label text-[color:var(--color-text-tertiary)]', questionsShown ? 'px-2 pt-2' : 'pt-1')}>
        <span className="tabular-nums">{words.t('today.ask.all', { total })}</span>
        {bySeat.map((entry) => (
          <span key={entry.seat.slug} className="inline-flex items-center">
            <Link
              to="/$locale/organization/"
              search={{ view: 'meeting', room: entry.seat.slug }}
              data-testid="today-ask-seat"
              aria-label={words.t('today.ask.beforeMeeting', { seat: entry.seat.title })}
              className={link}
            >
              {words.t('today.ask.seat', { seat: entry.mine ? words.t('today.promises.me') : entry.seat.title, count: entry.count })}
            </Link>
          </span>
        ))}
      </p>
    </section>
  );
}

/** Drafts waiting and sources not yet read: short rows that open Deliverables and Organization. */
export function WaitingSections({ today, words }: { today: OrganizationToday; words: TodayWords }) {
  return (
    <>
      {today.draftsWaiting.length > 0 ? (
        <section aria-labelledby="today-drafts" data-testid="today-drafts" className="flex min-w-0 flex-col">
          <SectionHeading id="today-drafts" title={words.t('today.drafts.title')} count={today.draftsWaiting.length} />
          <RowList label={words.t('today.drafts.title')}>
            {today.draftsWaiting.map((draft) => (
              <RowItem key={draft.path}>
                <Link to="/$locale/deliverables/" data-row data-testid="today-draft-row" className={cn(ROW, 'h-10 grid-cols-[0.75rem_minmax(0,1fr)_minmax(0,4rem)]')}>
                  <FileText size={ICON_SIZE.sm} aria-hidden className="text-[color:var(--color-text-tertiary)]" />
                  <span className={cn(TWO_LINES, 'text-body leading-body text-[color:var(--color-text-primary)]')}>{draft.title ?? draft.path.split('/').pop()}</span>
                  <span className="text-right text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">{draft.written ? words.day(draft.written) : ''}</span>
                </Link>
              </RowItem>
            ))}
          </RowList>
        </section>
      ) : null}
      {today.sourcesUnread.length > 0 ? (
        <section aria-labelledby="today-unread" data-testid="today-unread" className="flex min-w-0 flex-col">
          <SectionHeading id="today-unread" title={words.t('today.unread.title')} count={today.sourcesUnread.length} />
          <RowList label={words.t('today.unread.title')}>
            {today.sourcesUnread.map((source) => (
              <RowItem key={source}>
                <Link to="/$locale/organization/" data-row data-testid="today-unread-row" title={source} className={cn(ROW, 'h-10 grid-cols-[0.75rem_minmax(0,1fr)]')}>
                  <Inbox size={ICON_SIZE.sm} aria-hidden className="text-[color:var(--color-text-tertiary)]" />
                  <span className={cn(TWO_LINES, 'font-mono text-label leading-label text-[color:var(--color-text-secondary)]')}>{source.split('/').pop()}</span>
                </Link>
              </RowItem>
            ))}
          </RowList>
        </section>
      ) : null}
    </>
  );
}

/**
 * A day with nothing new and nothing past due: one sentence, then today and the five days after it,
 * each promise due then named under its day.
 */
export function CalmDay({ today, words }: { today: OrganizationToday; words: TodayWords }) {
  const days = nextDays(today.today, today.calm?.nextDays ?? [], 5);
  return (
    <section aria-labelledby="today-calm" data-testid="today-calm" className="flex min-w-0 flex-col gap-6">
      <h2 id="today-calm" className="break-words text-display leading-display font-[var(--font-weight-strong)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)]">
        {words.t('today.calm.sentence')}
      </h2>
      <ol aria-label={words.t('today.calm.nextDays')} data-testid="today-next-days" className="grid min-w-0 grid-cols-6">
        {days.map((entry, index) => (
          <li key={entry.day} data-testid="today-next-day" data-day={entry.day} className="flex min-w-0 flex-col gap-2 [&>*:not(:nth-child(2))]:pr-3">
            <span className={cn('text-label leading-label tabular-nums', index === 0 ? 'font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-tertiary)]')}>
              {index === 0 ? words.t('today.promises.today') : words.day(entry.day)}
            </span>
            <span className="relative flex h-3 items-center">
              <span aria-hidden className={cn('absolute h-px bg-[color:var(--color-divider)]', index === 0 ? 'left-1 right-0' : 'inset-x-0')} />
              {entry.promises.length > 0 ? <PromiseMark late={false} className="relative" /> : index === 0 ? <span aria-hidden className="relative size-1.5 rounded-full bg-[color:var(--color-text-primary)]" /> : null}
            </span>
            {entry.promises.map((promise) => (
              <Link
                key={promise.commitment.slug}
                to="/$locale/organization/"
                search={{ document: promise.commitment.slug }}
                data-testid="today-next-day-promise"
                className={cn(controlClass({ shape: 'link', size: 'sm', tone: 'strong' }), 'flex-col items-start gap-0 text-left')}
              >
                <span className="break-words text-body leading-body">{promise.commitment.title}</span>
                <span className="text-label leading-label text-[color:var(--color-text-tertiary)]">
                  {words.parties(partiesOf(promise.from, today.seat), partiesOf(promise.to, today.seat))}
                </span>
              </Link>
            ))}
          </li>
        ))}
      </ol>
    </section>
  );
}
