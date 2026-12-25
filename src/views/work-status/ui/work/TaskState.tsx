import type { ReactNode } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { newestStepOf } from '@/shared/lib/work-status/signals/running-board';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';

import { hasEnded, type AgentDoing } from '../../model/work/work-desk';
import type { ListRow } from '../sessions/list-layout';
import { RunningBar } from '../sessions/StateWord';
import { useAge } from '../sessions/use-age';
import { useSecondsSince } from './use-seconds-since';
import { lostPlaceOf, usePlaceWords } from './use-place-words';
import { runsElsewhere, waitsForPerson } from './work-rows';

const LINE_CLASS = 'flex h-5 min-w-0 items-center gap-2 text-label leading-label tabular-nums text-[color:var(--color-text-secondary)]';
const Square = () => <svg aria-hidden width="8" height="8" className="flex-none text-[color:var(--color-text-tertiary)]"><rect x="0.6" y="0.6" width="6.8" height="6.8" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.2" /></svg>;

const Dot = ({ className }: { className?: string }) => <span aria-hidden className={cn('size-2 flex-none rounded-full bg-current', className)} />;
const Unseen = () => <Dot className="text-[color:var(--color-text-primary)]" />;

function Said({ mark, word, sinceMs, nowMs }: { mark?: ReactNode; word: string; sinceMs: number; nowMs: number }) {
  const { words } = useAge(sinceMs, nowMs);
  return (
    <>
      {mark}
      <span className="truncate">{word}</span>
      <span className="flex-none text-[color:var(--color-text-tertiary)]">{words}</span>
    </>
  );
}

function Sentence({ mark, text, sinceMs, nowMs }: { mark?: ReactNode; text: (age: string) => string; sinceMs: number; nowMs: number }) {
  const { words } = useAge(sinceMs, nowMs);
  return (
    <>
      {mark}
      <span className="truncate">{text(words)}</span>
    </>
  );
}

function Making({ startedAt }: { startedAt: number }) {
  const t = useTranslations('workStatus.startWork');
  return <span className="truncate">{t('making', { seconds: useSecondsSince(startedAt) })}</span>;
}

/** What the task's agent does and since when, as far as this screen saw it begin. */
export interface TaskSpell {
  doing: AgentDoing;
  sinceMs: number | null;
  /** Continue opened it, and it was given nothing to do yet. */
  isReopened: boolean;
}

/** Longer than Claude Code takes to load and Monitor to read its list, so by then it asks something. */
const LOADS_WITHIN_MS = 12_000;

function Starting({ sinceMs, nowMs }: { sinceMs: number | null; nowMs: number }) {
  const t = useTranslations('workStatus.startWork');
  return <span className="truncate">{t(sinceMs !== null && nowMs - sinceMs >= LOADS_WITHIN_MS ? 'lookThere' : 'starting')}</span>;
}

/** The agent's state as Monitor reads it, with the one time that belongs to it. */
function SessionState({ session, workingSinceMs, nowMs }: { session: ListRow; workingSinceMs: number | null; nowMs: number }) {
  const t = useTranslations('workStatus');
  const { agent, hue } = session;
  const newest = newestStepOf(agent)?.step ?? null;
  const bar = <RunningBar hue={hue} />;
  const sinceMs = workingSinceMs ?? (newest !== null && newest.endedAtMs === null ? newest.startedAtMs : null);
  const finishedAtMs = agent.line.kind === 'finished' ? agent.line.endedAtMs : null;
  if (waitsForPerson(session)) {
    const dot = <Dot />;
    const askedAtMs = agent.ask!.sinceMs;
    return (
      <span className="flex min-w-0 items-center gap-2 text-[color:var(--color-status-warning)]">
        {askedAtMs === null ? <>{dot}{t('group.needsYou')}</> : <Sentence mark={dot} text={(age) => `${t('group.needsYou')} ${t('age.for', { age })}`} sinceMs={askedAtMs} nowMs={nowMs} />}
      </span>
    );
  }
  switch (agent.state) {
    case 'working':
      return sinceMs === null
        ? <>{bar}<span className="truncate">{t('group.working')}</span></>
        : <Said mark={bar} word={t('group.working')} sinceMs={sinceMs} nowMs={nowMs} />;
    case 'failed':
      return agent.lastSignAtMs === null ? <>{t('state.failed')}</> : (
        <span className="flex min-w-0 text-[color:var(--workshop-act-text)]"><Sentence text={(age) => t('row.failed', { age })} sinceMs={newest?.endedAtMs ?? agent.lastSignAtMs} nowMs={nowMs} /></span>
      );
    case 'quiet':
      return agent.lastSignAtMs === null ? null : <Sentence text={(age) => t('row.subagent.quiet', { age })} sinceMs={agent.lastSignAtMs} nowMs={nowMs} />;
    case 'finished':
      return finishedAtMs === null ? <><Unseen /><span className="truncate">{t('group.finished')}</span></> : <Sentence mark={<Unseen />} text={(age) => t('row.finished', { age })} sinceMs={finishedAtMs} nowMs={nowMs} />;
    default:
      return finishedAtMs === null ? <span className="truncate">{t('group.idle')}</span> : <Said word={t('group.idle')} sinceMs={finishedAtMs} nowMs={nowMs} />;
  }
}

/** A task's second line: what its agent does, or its branch while Monitor has not read the agent. */
export function TaskState({ task, session, isStopping, stayedListed, endedAtMs, spell, nowMs }: { task: StartedTask; isStopping: boolean; stayedListed: boolean; session: ListRow | null; endedAtMs: number | null; spell: TaskSpell; nowMs: number }) {
  const t = useTranslations('workStatus');
  const format = useFormatter();
  const placeWords = usePlaceWords();
  const elsewhere = runsElsewhere(task, session) ? session : null;
  const isAtRest = session?.agent.state === 'finished' || session?.agent.state === 'idle';
  const said = () => {
    if (stayedListed) return <span className="truncate">{t('startWork.stayedListed')}</span>;
    if (isStopping) return <span className="truncate">{t('startWork.stopping')}</span>;
    if (task.phase.is === 'failed') return <span className="truncate text-[color:var(--workshop-act-text)]">{t('startWork.notStarted')}</span>;
    if (task.phase.is === 'making') return <Making startedAt={task.startedAt} />;
    if (session !== null && waitsForPerson(session)) return <SessionState session={session} workingSinceMs={null} nowMs={nowMs} />;
    if (hasEnded(task)) {
      const lost = lostPlaceOf(task);
      if (lost) return <span className="truncate">{placeWords(task, lost).short}</span>;
      const check = task.account?.check;
      if (check?.is === 'running') return <span className="truncate">{t('taskAccount.checking')}</span>;
      if ((check?.is === 'refused' && task.holdsMessage) || (task.fromEarlierRun === 'noAgentOpened' && !elsewhere)) return <span className="truncate text-[color:var(--workshop-act-text)]">{t('startWork.notStarted')}</span>;
      // Its program runs on, so one that rests has not finished.
      if (elsewhere) return elsewhere.agent.state === 'working' ? <SessionState session={elsewhere} workingSinceMs={null} nowMs={nowMs} /> : <span className="truncate">{t('startWork.runs')}</span>;
      // One of an earlier run: when it stopped is not known, when it began is.
      if (task.terminals.length === 0 && endedAtMs === null) return <><Square /><span className="truncate">{t('startWork.begun', { age: format.relativeTime(task.startedAt, Math.max(nowMs, task.startedAt)) })}</span></>;
      return endedAtMs === null
        ? <><Square /><span className="truncate">{t('startWork.ended')}</span></>
        : <Sentence mark={<Square />} text={(age) => t('row.finished', { age })} sinceMs={endedAtMs} nowMs={nowMs} />;
    }
    if (spell.doing === 'starts') return <Starting sinceMs={spell.sinceMs} nowMs={nowMs} />;
    if (spell.doing === 'runs') return <span className="truncate">{t('startWork.runs')}</span>;
    if (spell.isReopened && isAtRest) return <span className="truncate">{t('startWork.reopened')}</span>;
    return session ? <SessionState session={session} workingSinceMs={spell.sinceMs} nowMs={nowMs} /> : <span className="truncate font-mono text-[color:var(--color-text-tertiary)]">{task.branch}</span>;
  };
  return <span data-testid="work-task-state" className={LINE_CLASS}>{said()}</span>;
}
