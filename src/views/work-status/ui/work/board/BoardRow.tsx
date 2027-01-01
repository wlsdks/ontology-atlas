import type { KeyboardEvent } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { StateGlyph } from '@/widgets/work-monitor';

import type { BoardLine } from '../../../model/board/board-lines';
import { hourBarsOf } from '../../../model/board/hour-bars';
import { rowClass, rowPressClass } from '../work-classes';
import { HourBars } from './HourBars';
import { MeetsGlyph } from './MeetsGlyph';
import { TalkGlyph } from './TalkGlyph';
import { boardGlyphOf, nowInkOf, useNowWords } from './use-now-words';

/** Who, what now and how much in the last hour. The hour leaves first where the list is narrow. */
export const BOARD_COLUMNS_CLASS = 'grid grid-cols-[minmax(0,15rem)_minmax(0,1fr)] items-center gap-x-4 @min-[36rem]/board:grid-cols-[14.5rem_minmax(0,1fr)_10.5rem]';
const HOUR_CLASS = 'hidden @min-[36rem]/board:flex';

const LIVE = new Set(['asks', 'failed', 'works']);

interface BoardRowProps {
  line: BoardLine;
  isOpen: boolean;
  /** Its agent wrote with the opened line's. */
  talksWithOpen: boolean;
  /** The project of a task that belongs to another one than the board's. */
  project: string | null;
  nowMs: number;
  onChoose: () => void;
  /** Goes to its terminal. */
  onEnter: () => void;
}

export function BoardRow({ line, isOpen, talksWithOpen, project, nowMs, onChoose, onEnter }: BoardRowProps) {
  const t = useTranslations('workStatus.board');
  const say = useNowWords();
  const { group, name, now, hour, sinceMs } = line;
  const isLive = LIVE.has(group);
  const bars = hourBarsOf(hour, nowMs, { fromMs: sinceMs, toMs: isLive ? nowMs : null });
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const rows = [...(event.currentTarget.closest('[data-board-list]')?.querySelectorAll<HTMLButtonElement>('[data-board-row]') ?? [])];
    const next = rows[rows.indexOf(event.currentTarget) + (event.key === 'ArrowDown' ? 1 : -1)];
    event.preventDefault();
    next?.focus();
    next?.click();
  };
  const words = say(now, nowMs);
  return (
    <li data-glide={line.key} data-glide-group={group} className={rowClass(isOpen)}>
      <button
        type="button"
        data-testid="board-row"
        data-board-row={line.key}
        data-now={now.is}
        data-worktree-id={line.worktree?.id}
        aria-current={isOpen || undefined}
        title={line.worktree?.branch ?? undefined}
        onClick={({ currentTarget }) => {
          // WebKit gives a pressed button no focus, and the arrows go on from here.
          currentTarget.focus({ preventScroll: true });
          onChoose();
        }}
        onDoubleClick={onEnter}
        onKeyDown={onKeyDown}
        className={cn(BOARD_COLUMNS_CLASS, 'h-11.5', rowPressClass)}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <StateGlyph glyph={boardGlyphOf(line)} isQuiet={group === 'merged'} />
          <span className={cn('truncate text-body-lg leading-body-lg', isOpen && 'font-[var(--font-weight-emphasis)]', isLive ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}>{name}</span>
          {talksWithOpen ? <TalkGlyph label={t('talks.withOpen')} /> : null}
          {project ? <span className="max-w-24 flex-none truncate text-label leading-label text-[color:var(--color-text-tertiary)]">{project}</span> : null}
        </span>
        <span title={words} className={cn('flex min-w-0 items-center gap-1.75 text-body leading-body tabular-nums', nowInkOf(line))}>
          {line.meets.length > 0 && (group === 'works' || group === 'left' || group === 'onBase') ? <MeetsGlyph /> : null}
          <span className="truncate">{words}</span>
        </span>
        <span title={t(line.counts === 'steps' ? 'hourSteps' : 'hourFiles')} className={HOUR_CLASS}><HourBars bars={JSON.stringify(bars)} works={group === 'works' && boardGlyphOf(line) === 'works'} /></span>
      </button>
    </li>
  );
}
