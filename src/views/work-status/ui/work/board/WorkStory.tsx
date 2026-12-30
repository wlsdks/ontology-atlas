import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useCommitAge } from '@/widgets/work-monitor';

import type { StoryEvent } from '../../../model/board/work-story';
import { basename } from './use-now-words';

/** More than this is read in the terminal or in Git. */
const MOST_EVENTS = 12;

interface StoryNow {
  mark: ReactNode;
  words: string;
  detail: string | null;
  ink?: string;
}

function EventRow({ when, mark, words, detail, isLast, ink = 'text-[color:var(--color-text-primary)]', isNow = false }: { when: string; mark: ReactNode; words: string; detail: string | null; isLast: boolean; ink?: string; isNow?: boolean }) {
  return (
    <li data-testid="board-event" className="relative flex h-12 items-center gap-4">
      <span className={cn('w-18 flex-none text-body leading-body tabular-nums', isNow ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-tertiary)]')}>{when}</span>
      <span aria-hidden className="grid w-3.5 flex-none place-items-center">{mark}</span>
      {isLast ? null : <span aria-hidden className="absolute left-[calc(5.5rem+6px)] top-[calc(50%+11px)] h-6.5 w-0.5 rounded-micro bg-[color:var(--color-border-strong)]" />}
      <span className="flex min-w-0 items-baseline gap-2.5 pl-1">
        <span className={cn('flex-none text-body-lg leading-body-lg', ink)}>{words}</span>
        {detail ? <span title={detail} className="truncate text-body leading-body text-[color:var(--color-text-tertiary)]">{detail}</span> : null}
      </span>
    </li>
  );
}

/** What happened, the newest first, under what goes on now. */
export function WorkStory({ now, events, nowMs }: { now: StoryNow | null; events: readonly StoryEvent[]; nowMs: number }) {
  const t = useTranslations('workStatus.board');
  const ago = useTranslations('workStatus.age');
  const age = useCommitAge();
  const wordsOf = (event: StoryEvent): [words: string, detail: string | null] => {
    switch (event.is) {
      case 'commit':
        return [t('event.commit'), event.subject];
      case 'tested':
      case 'built':
        return [t(`event.${event.is}${event.hasFailed ? 'Failed' : ''}`), event.times > 1 ? t('event.times', { count: event.times }) : null];
      case 'handedOn':
        return [t('event.handedOn'), event.task];
      case 'did': {
        const { step: { line }, does, others } = event;
        const first = line.words[0];
        const name = (does === 'edits' || does === 'reads') && first ? basename(first) : (line.description ?? line.words.join(' '));
        return [t(`event.did.${does}`), others > 0 ? t('event.andMore', { name, count: others }) : name];
      }
      default:
        return [t(`event.${event.is}`), null];
    }
  };
  // How it began ends the list also where the middle is left out.
  const shown = events.length > MOST_EVENTS ? [...events.slice(0, MOST_EVENTS - 1), events.at(-1)!] : events;
  if (now === null && shown.length === 0) return <p className="text-body leading-body text-[color:var(--color-text-tertiary)]">{t('noEvents')}</p>;
  return (
    <ol data-testid="board-story">
      {now ? <EventRow isNow when={t('now.now')} mark={now.mark} words={now.words} detail={now.detail} ink={now.ink} isLast={shown.length === 0} /> : null}
      {shown.map((event, place) => {
        const [words, detail] = wordsOf(event);
        const hasFailed = 'hasFailed' in event && event.hasFailed;
        return <EventRow key={`${event.is} ${event.atMs} ${place}`} when={ago('ago', { age: age(nowMs - event.atMs) })} mark={<span className={cn('size-2 rounded-full', hasFailed ? 'bg-[color:var(--color-status-danger)]' : 'bg-[color:var(--color-text-tertiary)]')} />} words={words} detail={detail} isLast={place === shown.length - 1} />;
      })}
    </ol>
  );
}
