import { useId, type CSSProperties } from 'react';

import { cn } from '@/shared/lib/cn';
import type { FolderRole } from '@/shared/lib/organization/folder-roles';
import type { OrganizationDocumentRef, TodayPromise } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { Select } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';
import { ROW, RowItem, RowList } from '@/shared/ui/controls/row-list';
import { SectionHeading } from '@/shared/ui/layout/section-heading';

import { dayLine, partiesOf } from '../model/today-layout';
import type { TodayWords } from './today-words';

/** A promise's mark: a small square, outlined in the past-due hue when it is late, with the ground under it so no line runs through it. */
export function PromiseMark({ late, className, style }: { late: boolean; className?: string; style?: CSSProperties }) {
  return (
    <span
      aria-hidden
      style={style}
      className={cn(
        'block size-2.5 flex-none rounded-micro border-[1.5px] bg-[color:var(--color-canvas)]',
        late ? 'border-[color:var(--color-organization-past-due)]' : 'border-[color:var(--color-text-secondary)]',
        className,
      )}
    />
  );
}

/**
 * The promises on one line of days: today a tick and its word, each promise a square at its due day,
 * the days at both ends and each due day labelled where there is room. Drawn for the eye only: the
 * rows under it say every day in words.
 */
function DayLine({ today, promises, words }: { today: string; promises: readonly TodayPromise[]; words: TodayWords }) {
  const line = dayLine(today, promises.map((promise) => promise.due));
  const place = (at: number) => ({ left: `${at * 100}%` });
  return (
    <div data-testid="today-day-line" aria-hidden className="relative mx-1 mb-2 mt-1 h-10">
      <span className="absolute inset-x-0 top-3 h-px bg-[color:var(--color-divider)]" />
      <span className="absolute top-1 h-5 w-px -translate-x-1/2 bg-[color:var(--color-text-secondary)]" style={place(line.today)} />
      {line.marks.map((at, index) => (at === null ? null : (
        <PromiseMark
          key={promises[index]!.commitment.slug}
          late={promises[index]!.daysLate !== null}
          className="absolute top-3 -translate-x-1/2 -translate-y-1/2"
          style={place(at)}
        />
      )))}
      {line.labels.map((label) => (
        <span
          key={label.day}
          className={cn(
            'absolute top-6 whitespace-nowrap text-caption leading-caption tabular-nums',
            label.at === 0 ? '' : label.at === 1 ? '-translate-x-full' : '-translate-x-1/2',
            label.today ? 'font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-tertiary)]',
          )}
          style={place(label.at)}
        >
          {label.today ? words.t('today.promises.today') : words.day(label.day)}
        </span>
      ))}
    </div>
  );
}

/** One promise's row: what, from whom to whom, the day, and how late or soon. */
export function PromiseRow({ promise, seat, words }: { promise: TodayPromise; seat: OrganizationDocumentRef | null; words: TodayWords }) {
  const late = promise.daysLate !== null;
  return (
    <Link
      to="/$locale/organization/"
      search={{ document: promise.commitment.slug }}
      data-row
      data-testid="today-promise-row"
      data-mine={promise.mine ?? undefined}
      className={cn(ROW, 'h-14 grid-cols-[0.625rem_minmax(0,1fr)_auto_minmax(3.5rem,auto)]')}
    >
      <PromiseMark late={late} />
      <span className="flex min-w-0 flex-col">
        <span className="min-w-0 truncate text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]" title={promise.commitment.title}>{promise.commitment.title}</span>
        <span className="min-w-0 truncate text-label leading-label text-[color:var(--color-text-secondary)]">
          {words.parties(partiesOf(promise.from, seat), partiesOf(promise.to, seat))}
        </span>
      </span>
      <span className="text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">{promise.due ? words.day(promise.due) : ''}</span>
      <span className={cn('text-right text-label leading-label tabular-nums', late ? 'text-[color:var(--color-organization-past-due)]' : 'text-[color:var(--color-text-secondary)]')}>
        {promise.daysLate !== null
          ? words.t('today.risks.late', { days: promise.daysLate })
          : promise.daysUntil !== null ? words.t('today.risks.soon', { days: promise.daysUntil }) : ''}
      </span>
    </Link>
  );
}

/**
 * Which seat is the person's: one quiet line in the page's header, asking until a seat is chosen and
 * naming it after, the folder's roles in a list that changes it from the same line.
 */
export function SeatLine({ seat, roles, words, onChoose }: {
  seat: OrganizationDocumentRef | null;
  roles: readonly FolderRole[];
  words: TodayWords;
  onChoose: (slug: string | null) => void;
}) {
  const id = useId();
  if (roles.length === 0) return null;
  const none = '';
  return (
    <div data-testid="today-seat" data-seat={seat?.slug ?? undefined} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
      <span id={id} className="min-w-0 text-label leading-label text-[color:var(--color-text-tertiary)]">
        {seat ? words.t('today.seat.chosen') : words.t('today.seat.question')}
      </span>
      <Select
        quiet
        size="sm"
        ariaLabelledby={id}
        data-testid="today-seat-choice"
        value={seat?.slug ?? none}
        placeholder={words.t('today.seat.choose')}
        onChange={(value) => onChoose(value === none ? null : value)}
        options={[
          ...(seat ? [{ value: none, label: words.t('today.seat.none') }] : []),
          ...roles.map((role) => ({ value: role.slug, label: role.title })),
        ]}
      />
    </div>
  );
}

/** Promises: the line of days, then one row per open promise. */
export function PromisesSection({ today, promises, seat, words }: {
  today: string;
  promises: readonly TodayPromise[];
  seat: OrganizationDocumentRef | null;
  words: TodayWords;
}) {
  const give = promises.filter((promise) => promise.mine === 'give').length;
  const receive = promises.filter((promise) => promise.mine === 'receive').length;
  return (
    <section aria-labelledby="today-promises" data-testid="today-promises" className="flex min-w-0 flex-col">
      <SectionHeading
        id="today-promises"
        title={words.t('today.promises.title')}
        count={promises.length}
        aside={seat ? <span className="tabular-nums">{words.t('today.promises.mineCounts', { give, receive })}</span> : null}
      />
      {promises.length === 0 ? (
        <p className="text-body leading-body text-[color:var(--color-text-secondary)]">{words.t('today.promises.none')}</p>
      ) : (
        <>
          <DayLine today={today} promises={promises} words={words} />
          <RowList label={words.t('today.promises.title')}>
            {promises.map((promise) => (
              <RowItem key={promise.commitment.slug}>
                <PromiseRow promise={promise} seat={seat} words={words} />
              </RowItem>
            ))}
          </RowList>
        </>
      )}
    </section>
  );
}
