import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { StateGlyph } from '@/widgets/work-monitor';

import type { TaskRest } from '../../../../model/work/put-away';
import type { LeftInRow } from '../../../../model/work/left-to-do';
import { useLeftWords } from '../../left/use-left-words';
import { useUnsentNotes } from '../../left/use-unsent-notes';
import { useRoundAgeAt } from '../../use-age-at';
import { FOCUS_CLASS } from '../../work-classes';

export interface RestedRow {
  key: string;
  name: string;
  /** The project it works in, where the tasks of several stand together. */
  project: string | null;
  /** `null` once it rests no more, or until that is read. */
  rest: TaskRest | null;
  /** What its agent does since; such a row leaves the line as soon as the hand is gone. */
  standing: 'waits' | 'works' | 'rests';
  left: LeftInRow | null;
  isChosen: boolean;
}

interface RestRowProps {
  row: RestedRow;
  nowMs: number;
  /** Before its state, as far in as a row in full. */
  inset: string;
  /** In which phase of a move its place opens or closes. */
  moves: string | undefined;
  onChoose: () => void;
  onCard: (row: HTMLElement) => void;
}

/** A task that is put away, in one low line; a second one only for a failure, notes its agent was not sent or files that are not committed. */
export function RestRow({ row: { key, name, project, rest, standing, left, isChosen }, nowMs, inset, moves, onChoose, onCard }: RestRowProps) {
  const ofAge = useTranslations('workStatus.age');
  const ofList = useTranslations('workStatus.startWork.list');
  const roundAge = useRoundAgeAt();
  const uncommitted = useLeftWords(left?.is === 'uncommitted' ? left : null);
  const unsentNotes = useUnsentNotes(key);
  const age = rest?.endedAtMs == null ? null : roundAge(rest.endedAtMs, nowMs);
  const isUnread = rest?.isUnread === true;
  const hasFailed = rest?.failed === true && standing === 'rests';
  const isStrong = isUnread || isChosen || standing === 'waits';
  const second = hasFailed ? ofList('restFailed') : (unsentNotes ?? uncommitted);
  const glyph = standing !== 'rests' ? standing : hasFailed ? 'stopped' : isUnread ? 'done' : null;
  return (
    <li data-testid="work-rest-row" data-rest-row={key} data-unread={isUnread || undefined} data-waits={standing === 'waits' || undefined} data-room={moves && 'row'} data-moves={moves} className="overflow-hidden">
      <button
        type="button"
        data-row-button={key}
        aria-current={isChosen || undefined}
        title={project ? `${name}, ${project}` : name}
        onClick={onChoose}
        onContextMenu={(event) => {
          event.preventDefault();
          onCard(event.currentTarget);
        }}
        onKeyDown={(event) => {
          if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
          event.preventDefault();
          onCard(event.currentTarget);
        }}
        className={cn('grid min-h-7 w-full grid-cols-[0.875rem_minmax(0,1fr)_auto] content-center items-center gap-x-2.5 rounded-card py-1 pr-3 text-left transition-colors', inset, FOCUS_CLASS, isChosen ? 'bg-[color:var(--color-overlay-3)]' : 'hover:bg-[color:var(--color-overlay-2)]')}
      >
        <span className="grid size-3.5">{glyph ? <StateGlyph glyph={glyph} /> : null}</span>
        <span className={cn('truncate text-body leading-body', isStrong ? 'font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}>{name}</span>
        {glyph === 'done' || glyph === 'waits' ? <span className="sr-only">{ofList(glyph === 'done' ? 'restUnread' : 'restWaits', { count: 1 })}</span> : null}
        <span className="flex max-w-30 items-center gap-1.5 text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">
          {project ? <span className="min-w-0 truncate">{project}</span> : null}
          {age === null ? null : <span className="flex-none">{ofAge('ago', { age })}</span>}
        </span>
        {second === null ? null : <span data-second-line className={cn('col-start-2 -col-end-1 truncate text-label leading-label', hasFailed ? 'text-[color:var(--workshop-act-text)]' : unsentNotes ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-tertiary)]')}>{second}</span>}
      </button>
    </li>
  );
}
