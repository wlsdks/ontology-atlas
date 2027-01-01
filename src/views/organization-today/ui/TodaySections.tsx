import { FileText } from 'lucide-react';
import { useState } from 'react';

import { AGENTS_CHAT_ADDRESS } from '@/shared/config/destinations';
import { cn } from '@/shared/lib/cn';
import type { OrganizationToday } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { buttonVariants, controlClass } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { ROW, RowItem, RowList } from '@/shared/ui/controls/row-list';
import { SectionHeading } from '@/shared/ui/layout/section-heading';

import { useOrganizationAgent } from '@/widgets/agent-talk-panel';
import { SourceQuoteDialog, WaitingSourceRows } from '@/widgets/organization-claim';

import { newGroups, nextDays, partiesOf, splitQuestions } from '../model/today-layout';
import { PromiseMark } from './PromisesSection';
import { TWO_LINES } from './today-parts';
import type { TodayWords } from './today-words';

/**
 * What arrived in the last seven days: at most six answers as the crate chose them, under their
 * document's title once, each with the word of how sure it is. The heading counts every answer that
 * arrived. When every answer of the folder arrived in the window, as after a first read, nothing is
 * news against anything older: one sentence says so instead of six rows.
 */
export function NewSection({ today, words }: { today: OrganizationToday; words: TodayWords }) {
  if (today.new.total === 0) return null;
  const groups = newGroups(today.new.answers);
  const shown = today.new.answers.length;
  return (
    <section aria-labelledby="today-new" data-testid="today-new" data-every-answer-new={today.new.everyAnswerNew || undefined} className="flex min-w-0 flex-col">
      <SectionHeading
        id="today-new"
        title={words.t('today.new.title')}
        count={today.new.everyAnswerNew ? undefined : today.new.total}
        aside={today.new.everyAnswerNew ? null : (
          <span className="tabular-nums">
            {[
              today.new.since ? words.t('today.new.since', { date: words.day(today.new.since) }) : null,
              today.new.total > shown ? words.t('today.new.more', { shown, total: today.new.total }) : null,
            ].filter(Boolean).join(' · ')}
          </span>
        )}
      />
      {today.new.everyAnswerNew ? (
        <p data-testid="today-new-all" className="break-words px-2 text-body leading-body text-[color:var(--color-text-secondary)]">
          {words.t('today.new.allNew', { total: today.new.total })}
        </p>
      ) : (
        <RowList label={words.t('today.new.title')}>
          {groups.map((group) => (
            <li key={group.document.slug} data-testid="today-new-group" className="min-w-0 border-b border-[color:var(--color-divider)] py-1.5 last:border-b-0">
              <Link
                to="/$locale/organization/"
                search={{ document: group.document.slug }}
                data-row
                data-testid="today-new-document"
                className={cn(ROW, 'h-8 text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]')}
              >
                <span className="min-w-0 truncate">{group.document.title}</span>
              </Link>
              <ul className="flex min-w-0 flex-col">
                {group.answers.map((answer, index) => (
                  <li key={`${answer.says}\u0000${answer.to ?? answer.answer}\u0000${index}`} className="min-w-0">
                    <Link
                      to="/$locale/organization/"
                      search={{ document: answer.document.slug, says: answer.says }}
                      data-row
                      data-testid="today-new-row"
                      data-step={answer.step}
                      // The words on the row as they stand, after the document they are about. The spaces
                      // between the columns are not drawn; they keep the row's own text the same words.
                      aria-label={`${group.document.title}, ${words.says(answer.says)} ${words.answer(answer.says, answer.answer)} ${words.t(`steps.${answer.step}`)} ${words.day(answer.arrived)}`}
                      className={cn(ROW, 'h-9 grid-cols-[minmax(0,1fr)_minmax(0,6rem)_minmax(0,4rem)] pl-5')}
                    >
                      <span className={cn(TWO_LINES, 'text-body leading-body')}>
                        <span className="text-[color:var(--color-text-tertiary)]">{words.says(answer.says)} </span>
                        <span className="text-[color:var(--color-text-primary)]">{words.answer(answer.says, answer.answer)}</span>
                      </span>
                      {' '}
                      <span className={cn('truncate text-label leading-label', answer.step === 'differ' ? 'text-[color:var(--color-organization-tension)]' : 'text-[color:var(--color-text-tertiary)]')}>
                        {words.t(`steps.${answer.step}`)}
                      </span>
                      {' '}
                      <span className="text-right text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">{words.day(answer.arrived)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </RowList>
      )}
    </section>
  );
}

type Question = OrganizationToday['toAsk']['questions'][number];

/**
 * One question: its text and whom to ask unless it is the person's own. The first of a run of
 * questions on something to check first carries one caption above it that says so in words.
 */
function QuestionRow({ question, previous, words, showSeat }: { question: Question; previous: Question | undefined; words: TodayWords; showSeat: boolean }) {
  return (
    <RowItem>
      {question.onRisk && !previous?.onRisk ? (
        <p data-testid="today-ask-on-risk" className="px-2 pt-1 text-label leading-label text-[color:var(--color-text-tertiary)]">{words.t('today.ask.onRisk')}</p>
      ) : null}
      <Link
        to="/$locale/organization/"
        search={{ document: question.document.slug }}
        data-row
        data-testid="today-ask-row"
        data-on-risk={question.onRisk || undefined}
        data-mine={question.mine || undefined}
        className={cn(ROW, 'min-h-12 py-2', showSeat ? 'grid-cols-[minmax(0,1fr)_minmax(0,8rem)]' : 'grid-cols-[minmax(0,1fr)]')}
      >
        <span className="min-w-0 break-words text-body leading-body text-[color:var(--color-text-primary)]">{question.text}</span>
        {showSeat ? <span className={cn(TWO_LINES, 'text-label leading-label text-[color:var(--color-text-secondary)]')}>{question.ask?.title ?? ''}</span> : null}
      </Link>
    </RowItem>
  );
}

/**
 * At most four questions: those to ask others, each whole with whom to ask, and apart under their own
 * heading those asked of the person's own seat; then one line: the total, and a button per other seat
 * with its count that opens Organization's "Before a meeting" with that seat. Never a headline number.
 */
export function AskSection({ today, words, questionsShown = true }: {
  today: OrganizationToday;
  words: TodayWords;
  /** A calm day keeps only the line of seats under the heading. */
  questionsShown?: boolean;
}) {
  const { questions, total, bySeat } = today.toAsk;
  if (total === 0) return null;
  const { toOthers, mine } = splitQuestions(questions);
  const others = bySeat.filter((entry) => !entry.mine);
  const chip = cn(controlClass({ shape: 'pill', size: 'sm', tone: 'secondary', hoverInk: 'strong' }), 'tabular-nums');
  return (
    <section aria-labelledby="today-ask" data-testid="today-ask" className="flex min-w-0 flex-col">
      <SectionHeading id="today-ask" title={words.t('today.ask.title')} />
      {questionsShown && toOthers.length > 0 ? (
        <RowList label={words.t('today.ask.title')}>
          {toOthers.map((question, index) => <QuestionRow key={`${question.document.slug}\u0000${index}`} question={question} previous={toOthers[index - 1]} words={words} showSeat />)}
        </RowList>
      ) : null}
      {questionsShown && mine.length > 0 ? (
        <div data-testid="today-ask-mine" className="flex min-w-0 flex-col pt-4">
          <h3 id="today-ask-mine" className="px-2 pb-1 text-label leading-label font-[var(--font-weight-strong)] text-[color:var(--color-text-secondary)]">{words.t('today.ask.mine')}</h3>
          <RowList label={words.t('today.ask.mine')}>
            {mine.map((question, index) => <QuestionRow key={`${question.document.slug}\u0000${index}`} question={question} previous={mine[index - 1]} words={words} showSeat={false} />)}
          </RowList>
        </div>
      ) : null}
      <div data-testid="today-ask-seats" className={cn('flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]', questionsShown ? 'px-2 pt-3' : 'pt-1')}>
        <span className="tabular-nums">{words.t('today.ask.all', { total })}</span>
        {others.length > 0 ? <span aria-hidden>·</span> : null}
        {others.length > 0 ? <span>{words.t('today.ask.bySeat')}</span> : null}
        {others.map((entry) => (
          <Link
            key={entry.seat.slug}
            to="/$locale/organization/"
            search={{ view: 'meeting', room: entry.seat.slug }}
            data-testid="today-ask-seat"
            aria-label={words.t('today.ask.seatLink', { seat: entry.seat.title, count: entry.count })}
            className={chip}
          >
            {words.t('today.ask.seat', { seat: entry.seat.title, count: entry.count })}
          </Link>
        ))}
      </div>
    </section>
  );
}

/** Drafts waiting: short rows, each opening its own document in Deliverables. */
export function DraftsSection({ today, words, onOpen }: { today: OrganizationToday; words: TodayWords; onOpen: (path: string) => void }) {
  if (today.draftsWaiting.length === 0) return null;
  return (
    <section aria-labelledby="today-drafts" data-testid="today-drafts" className="flex min-w-0 flex-col">
      <SectionHeading id="today-drafts" title={words.t('today.drafts.title')} count={today.draftsWaiting.length} />
      <RowList label={words.t('today.drafts.title')}>
        {today.draftsWaiting.map((draft) => (
          <RowItem key={draft.path}>
            <Link to="/$locale/deliverables/" onClick={() => onOpen(draft.path)} data-row data-testid="today-draft-row" className={cn(ROW, 'h-10 grid-cols-[0.75rem_minmax(0,1fr)_minmax(0,4rem)]')}>
              <FileText size={ICON_SIZE.sm} aria-hidden className="text-[color:var(--color-text-tertiary)]" />
              <span className={cn(TWO_LINES, 'text-body leading-body text-[color:var(--color-text-primary)]')}>{draft.title ?? draft.path.split('/').pop()}</span>
              <span className="text-right text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">{draft.written ? words.day(draft.written) : ''}</span>
            </Link>
          </RowItem>
        ))}
      </RowList>
    </section>
  );
}

const HEADLINE = 'break-words text-display leading-display font-[var(--font-weight-strong)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)]';

/**
 * Sources nobody has read come before anything else the day says: how many wait, each opened here to
 * be read, and the way to where an agent reads them.
 */
/**
 * How many sources wait, and the way to have them read: Organization, whose button starts the read,
 * or, while no agent is connected, connecting one, since that button is not there yet.
 */
export function UnreadHeadline({ sources, rootPath, words }: { sources: readonly string[]; rootPath: string | null; words: TodayWords }) {
  const [reading, setReading] = useState<{ path: string; open: boolean } | null>(null);
  const agentMissing = useOrganizationAgent(rootPath).route === 'unavailable';
  return (
    <section aria-labelledby="today-unread" data-testid="today-unread" className="flex min-w-0 flex-col gap-3">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <h2 id="today-unread" className={HEADLINE}>{words.t('today.unread.headline', { count: sources.length })}</h2>
        {agentMissing ? (
          <Link {...AGENTS_CHAT_ADDRESS} data-testid="today-connect-agent" className={cn(buttonVariants({ variant: 'outline', size: 'sm' }))}>
            {words.t('start.connect')}
          </Link>
        ) : (
          <Link to="/$locale/organization/" data-testid="today-read-in-organization" className={cn(buttonVariants({ variant: 'outline', size: 'sm' }))}>
            {words.t('start.readThere')}
          </Link>
        )}
      </div>
      <WaitingSourceRows rootPath={rootPath} sources={sources} label={words.t('today.unread.title')} onOpen={(path) => setReading({ path, open: true })} className="-mx-2.5 max-w-[40rem]" />
      {reading ? <SourceQuoteDialog open={reading.open} onClose={() => setReading({ ...reading, open: false })} rootPath={rootPath} source={reading.path} quote="" /> : null}
    </section>
  );
}

/**
 * A day with nothing new and nothing past due: one sentence, then today and the five days after it,
 * each promise due then named under its day. Sources waiting to be read take the sentence's place:
 * a day is not calm while they do.
 */
export function CalmDay({ today, words }: { today: OrganizationToday; words: TodayWords }) {
  const days = nextDays(today.today, today.calm?.nextDays ?? [], 5);
  return (
    <section aria-labelledby="today-calm" data-testid="today-calm" className="flex min-w-0 flex-col gap-6">
      {today.sourcesUnread.length === 0 ? <h2 id="today-calm" className={HEADLINE}>{words.t('today.calm.sentence')}</h2> : <h2 id="today-calm" className="sr-only">{words.t('today.calm.nextDays')}</h2>}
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
