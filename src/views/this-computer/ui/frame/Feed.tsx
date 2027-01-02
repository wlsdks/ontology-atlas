import type { ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';
import { MiddleCut } from '@/shared/ui/middle-cut-name/middle-cut-name';

import { QUIET } from './Box';

export interface FeedEvent {
  key: string;
  time: string;
  /** 20 wide: a session's tile, or the icon of what was done. */
  mark: ReactNode;
  title: ReactNode;
  tone?: 'plain' | 'waits' | 'failed';
  detail?: { text: string; face: 'words' | 'command' | 'file'; after?: string };
  /** How long, at the right edge. */
  took?: string;
  onPress?: () => void;
}

const INK: Record<NonNullable<FeedEvent['tone']>, string> = {
  plain: 'text-[color:var(--color-text-primary)]',
  waits: 'text-[color:var(--color-status-warning)]',
  failed: 'text-[color:var(--color-danger-text-strong)]',
};
/** Of a file's path, what never gives way: about its name. */
const FILE_END = 24;

function Detail({ text, face, after }: Omit<NonNullable<FeedEvent['detail']>, 'after'> & { after?: ReactNode }) {
  const code = 'font-terminal text-code leading-label';
  return (
    <span title={text} className="flex h-4.5 min-w-0 items-center gap-1.5 text-body leading-label text-[color:var(--color-text-tertiary)]">
      <span className={cn('flex min-w-0', face !== 'words' && code)}>
        {face === 'file' ? <MiddleCut name={text} keepEnd={FILE_END} wholeUpTo={FILE_END + 8} /> : <span className="min-w-0 truncate">{text}</span>}
      </span>
      {after === undefined ? null : <span className="flex-none">{after}</span>}
    </span>
  );
}

function Row({ event, isLast }: { event: FeedEvent; isLast: boolean }) {
  const { time, mark, title, tone = 'plain', detail, took, onPress } = event;
  const body = (
    <>
      <span className={cn('absolute left-0 top-2 h-5', QUIET)}>{time}</span>
      <span aria-hidden className="absolute left-15.5 top-2 grid size-5 place-items-center text-[color:var(--color-text-secondary)] @min-[360px]/feed:left-19">{mark}</span>
      <span className="absolute inset-y-0 left-23 right-0 flex flex-col pt-2 @min-[360px]/feed:left-28">
        <span className="flex h-5 min-w-0 items-center justify-between gap-3 text-body-lg leading-body-lg">
          <span className={cn('min-w-0 truncate', INK[tone])}>{title}</span>
          {took === undefined ? null : <span className={cn('flex-none', detail !== undefined && 'hidden @min-[360px]/feed:block', QUIET)}>{took}</span>}
        </span>
        {detail === undefined ? null : <Detail {...detail} after={took === undefined ? detail.after : <>{detail.after}<span className="@min-[360px]/feed:hidden">{took}</span></>} />}
      </span>
    </>
  );
  return (
    <li data-testid="computer-event" className={cn('relative', detail === undefined ? 'h-9 flex-none' : 'min-h-12 max-h-19 flex-1')}>
      {onPress === undefined ? body : (
        <button type="button" onClick={onPress} className="absolute inset-0 text-left outline-hidden before:absolute before:-inset-x-2 before:inset-y-px before:rounded-chip hover:before:bg-[color:var(--color-overlay-2)] focus-visible:before:ring-2 focus-visible:before:ring-inset focus-visible:before:ring-[color:var(--color-indigo-focus-ring)]">
          {body}
        </button>
      )}
      {isLast ? null : <span aria-hidden className="pointer-events-none absolute -bottom-0.75 left-18 top-8.25 w-0.5 -translate-x-1/2 rounded-full bg-[color:var(--color-text-primary)] opacity-24 @min-[360px]/feed:left-21.5" />}
    </li>
  );
}

/** An event on one line of a list's row: when and what under its name, the rest beside. */
export const FeedLine = ({ event: { time, title, tone = 'plain', detail } }: { event: FeedEvent }) => (
  <li className="grid h-6 grid-cols-[238px_minmax(0,1fr)] items-center @max-[860px]/list:grid-cols-[196px_minmax(0,1fr)]">
    <span className="flex min-w-0 pr-3 text-body leading-body">
      <span className="w-14 flex-none text-[color:var(--color-text-tertiary)]">{time}</span>
      <span className={cn('min-w-0 truncate', INK[tone])}>{title}</span>
    </span>
    {detail === undefined ? null : <Detail {...detail} />}
  </li>
);

/** Events in a `Card`, newest first, a line from mark to mark. The rows of two lines share the height the card has. */
export function Feed({ events, label }: { events: readonly FeedEvent[]; label?: string }) {
  return (
    <ol aria-label={label} className="@container/feed flex h-full flex-col">
      {events.map((event, index) => <Row key={event.key} event={event} isLast={index === events.length - 1} />)}
    </ol>
  );
}
