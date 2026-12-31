import { useId } from 'react';
import { ChevronDown } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { newestEndFirst } from '../../../../model/work/put-away';
import { FOCUS_CLASS } from '../../work-classes';
import { Stem } from '../Stem';
import type { PutAway } from './put-away-state';
import { RestRow, type RestedRow } from './RestRow';

interface RestLineProps {
  /** At least one. */
  rows: readonly RestedRow[];
  /** It stands on the line of its project; a list grouped by state has none. */
  hasStem: boolean;
  isOpen: boolean;
  move: PutAway['move'];
  nowMs: number;
  onToggle: () => void;
  onChoose: (key: string) => void;
  onCard: (key: string, row: HTMLElement) => void;
}

const NO_TIME = { endedAtMs: null };

/** The tasks of one project that rest, at its end: one line that counts them and opens in place, or the one row where there is one. */
export function RestLine({ rows, hasStem, isOpen, move, nowMs, onToggle, onChoose, onCard }: RestLineProps) {
  const t = useTranslations('workStatus.startWork.list');
  const lowsId = useId();
  const moved = rows.filter(({ key }) => move?.keys.includes(key));
  const others = rows.filter((row) => !moved.includes(row));
  const phase = moved.length > 0 ? move!.phase : null;
  const hasLine = rows.length > 1;
  const stoodAsLine = others.length > 1;
  const isShownWhole = isOpen || !hasLine;
  const isShowingMoved = !isShownWhole && phase !== null;
  // The open row stays in sight as the line is closed over it, until the hand is gone and it stands in full.
  const lows = rows.filter((row) => isShownWhole || row.isChosen || (isShowingMoved && (moved.includes(row) || !stoodAsLine)));
  // Those that travel together keep the order they stood in, so none passes another.
  const ordered = isShowingMoved ? [...lows.filter((row) => moved.includes(row)), ...lows.filter((row) => !moved.includes(row))] : lows.toSorted((a, b) => newestEndFirst(a.rest ?? NO_TIME, b.rest ?? NO_TIME));
  // What travels is counted once it is there.
  const counted = phase === 'leaves' && stoodAsLine ? others : rows;
  const unread = counted.filter(({ rest, standing }) => rest?.isUnread && standing === 'rests').length;
  const waiting = counted.filter(({ standing }) => standing === 'waits').length;
  const hasGround = hasLine && lows.length > 0;
  const opens = phase === 'leaves' ? phase : undefined;
  const shuts = phase === 'shuts' && isShowingMoved ? phase : undefined;
  const groundMoves = shuts ?? (opens && !(stoodAsLine && isOpen) ? opens : undefined);
  const inset = hasStem ? 'pl-1.75' : 'pl-3';
  return (
    <li data-testid="work-rests" data-arrives={(opens && others.length === 0) || undefined} className={cn('group/row relative', hasStem ? 'mx-1 pl-8.25' : 'mx-2')}>
      {hasStem ? <Stem place="worktree" /> : null}
      <div data-room={groundMoves && 'ground'} data-moves={groundMoves} className={cn('rounded-card', hasGround && 'mb-1 bg-[color:var(--color-canvas)]')}>
        {hasLine ? (
          <button
            type="button"
            data-testid="work-rest-line"
            data-holds={rows.map(({ key }) => key).join(' ')}
            aria-expanded={isOpen}
            aria-controls={hasGround ? lowsId : undefined}
            data-room={opens && !stoodAsLine ? 'line' : undefined}
            data-moves={stoodAsLine ? undefined : opens}
            onClick={onToggle}
            className={cn('grid h-8 w-full grid-cols-[0.875rem_minmax(0,1fr)_auto] items-center gap-x-2.5 overflow-hidden rounded-card pr-3 text-left transition-colors hover:bg-[color:var(--color-overlay-2)]', inset, FOCUS_CLASS)}
          >
            <ChevronDown size={ICON_SIZE.md} aria-hidden className={cn('text-[color:var(--color-text-tertiary)] transition-transform duration-[var(--motion-fast)] motion-reduce:transition-none', ((!isOpen && phase === null) || shuts) && '-rotate-90', groundMoves === 'leaves' && 'delay-(--motion-settle)')} />
            <span className="truncate text-body leading-body text-[color:var(--color-text-secondary)]">{t('restCount', { count: counted.length })}</span>
            {waiting > 0 ? <span className="text-label leading-label tabular-nums text-[color:var(--color-status-warning)]">{t('restWaits', { count: waiting })}</span>
              : unread > 0 ? <span className="text-label leading-label font-[var(--font-weight-emphasis)] tabular-nums text-[color:var(--color-text-primary)]">{t('restUnread', { count: unread })}</span>
              : null}
          </button>
        ) : null}
        {lows.length > 0 ? (
          <ul id={lowsId}>
            {ordered.map((row) => (
              <RestRow key={row.key} row={row} nowMs={nowMs} inset={inset} moves={shuts ?? (moved.includes(row) ? opens : undefined)} onChoose={() => onChoose(row.key)} onCard={(element) => onCard(row.key, element)} />
            ))}
            {hasGround ? <li aria-hidden data-room={groundMoves && 'foot'} data-moves={groundMoves} className="h-1.5" /> : null}
          </ul>
        ) : null}
      </div>
    </li>
  );
}
