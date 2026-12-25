import { useState, type CSSProperties } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { WorktreeActivity } from '@/shared/lib/work-status/tauri-work-status';

import type { MonitorActions, SessionHue } from '../../model/monitor-view';
import { hasEnded } from '../../model/work/work-desk';
import { isQuestionKnown, useAskQuestion } from '../ask/ask-words';
import { WaitCard } from '../ask/WaitCard';
import { SessionTile } from '../SessionTile';
import { WaitWord } from '../sessions/StateWord';
import { TaskMark } from './TaskMark';
import { TaskState, type TaskSpell } from './TaskState';
import { FOCUS_CLASS } from './work-classes';
import { runsElsewhere, waitsForPerson, type WorkRow } from './work-rows';

const AMBER: CSSProperties = { backgroundColor: 'var(--color-amber-source-a12)' };
const AMBER_EDGE = 'border border-[color:var(--color-amber-source-a42)]';

export interface WorkRowItemProps {
  row: WorkRow;
  name: string;
  hue: SessionHue;
  chosen: boolean;
  /** Who waits longest is asked about in full. */
  first: boolean;
  /** The terminal it asks in is in front already, so its question is not said twice. */
  isInFront: boolean;
  /** Another repository than the one this screen reads. */
  repository: string | null;
  isStopping: boolean;
  /** It was to be taken off the list, and could not be. */
  stayedListed: boolean;
  endedAtMs: number | null;
  spell: TaskSpell;
  /** The stage beside the list offers Continue for it already. */
  continuesThere: boolean;
  activity: WorktreeActivity | null;
  nowMs: number;
  actions: MonitorActions;
  onChoose: () => void;
  onContinue: () => void;
  /** Goes to the terminal the agent asks in; none when Atlas does not hold it. */
  onAnswerThere?: () => void;
}

/** A task of the list, or an agent started elsewhere that waits: who it is, what it does, and what it asks. */
export function WorkRowItem({ row, name, hue, chosen, first, isInFront, repository, isStopping, stayedListed, endedAtMs, spell, continuesThere, activity, nowMs, actions, onChoose, onContinue, onAnswerThere }: WorkRowItemProps) {
  const t = useTranslations('workStatus.startWork');
  const question = useAskQuestion();
  const { session } = row;
  const waits = waitsForPerson(session);
  const canGoOn = !waits && !continuesThere && row.kind === 'task' && row.task.canContinue && hasEnded(row.task) && !runsElsewhere(row.task, session);
  const isUnseen = row.kind === 'task' && !hasEnded(row.task) && spell.doing === 'rests' && !spell.isReopened && session?.agent.state === 'finished';
  const isAskedInFull = waits && !isInFront && (first || chosen);
  return (
    <li
      data-testid="work-row"
      data-glide={row.key}
      data-kind={row.kind}
      data-state={session?.agent.state}
      data-waits={waits || undefined}
      style={waits ? AMBER : undefined}
      className={cn(
        'relative mb-1.5 ml-2',
        // The chosen row runs into what it opened.
        chosen ? 'rounded-l-panel pr-2' : 'mr-2 rounded-panel',
        waits ? isAskedInFull && [AMBER_EDGE, chosen && 'border-r-transparent'] : chosen ? 'bg-[color:var(--color-elevated)]' : 'transition-colors hover:bg-[color:var(--color-overlay-2)]',
      )}
    >
      <button
        type="button"
        data-row-button={row.key}
        aria-current={chosen || undefined}
        title={name}
        onClick={onChoose}
        className={cn('flex w-full gap-2.5 rounded-panel px-3 pt-3 text-left', isAskedInFull ? 'pb-0' : 'pb-2.5', FOCUS_CLASS)}
      >
        {row.kind === 'task' ? <TaskMark hue={hue} /> : <span className="flex w-5 flex-none justify-center"><SessionTile number={row.session.number} hue={hue} /></span>}
        <span className="min-w-0 flex-1">
          <span className={cn('block truncate text-body-lg leading-body-lg font-[var(--font-weight-emphasis)]', chosen || waits || isUnseen ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}>{name}</span>
          {row.kind === 'task' ? <TaskState task={row.task} session={session} isStopping={isStopping} stayedListed={stayedListed} endedAtMs={endedAtMs} spell={spell} nowMs={nowMs} /> : <WaitWord sinceMs={row.session.agent.ask?.sinceMs ?? null} nowMs={nowMs} />}
          {repository ? <span className="mt-0.5 block truncate text-label leading-label text-[color:var(--color-text-secondary)]">{repository}</span> : null}
          {waits && !isAskedInFull && !isInFront && isQuestionKnown(session.agent.ask!) ? <span className="mt-0.5 block truncate text-body leading-body text-[color:var(--color-text-primary)]">{question(session.agent.ask!)}</span> : null}
        </span>
      </button>
      {canGoOn ? (
        <button type="button" data-testid="work-row-continue" onClick={onContinue} className={cn('absolute bottom-1.5 right-2 h-7 rounded-card px-2 text-body leading-body text-[color:var(--color-text-primary)] transition-colors hover:bg-[color:var(--color-overlay-3)]', FOCUS_CLASS)}>{t('continue')}</button>
      ) : null}
      {isAskedInFull ? (
        <div className="pl-7.5">
          <WaitCard narrow ask={session.agent.ask!} actions={actions} seeCommits={<Commits activity={activity} />} onAnswerThere={onAnswerThere} />
        </div>
      ) : null}
    </li>
  );
}

/** The commits a push would send, opened under the question on a press. */
function Commits({ activity }: { activity: WorktreeActivity | null }) {
  const t = useTranslations('workStatus.row');
  const [isOpen, setIsOpen] = useState(false);
  const commits = activity?.onBase ? [] : (activity?.commits ?? []);
  if (commits.length === 0) return null;
  return (
    <>
      <button
        type="button"
        data-testid="monitor-see-commits"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
        className={cn('-ml-1.5 h-8 rounded-card px-1.5 text-body leading-body text-[color:var(--color-text-secondary)] hover:text-[color:var(--color-text-primary)]', FOCUS_CLASS)}
      >
        {t('seeCommits', { count: commits.length })}
      </button>
      {isOpen ? (
        <ul className="basis-full text-label leading-label">
          {commits.map((commit) => <li key={commit.hash} title={commit.subject} className="truncate py-0.5 text-[color:var(--color-text-secondary)]">{commit.subject}</li>)}
        </ul>
      ) : null}
    </>
  );
}
