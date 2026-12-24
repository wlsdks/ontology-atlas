import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { newestStepOf } from '@/shared/lib/work-status/signals/running-board';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';

import { hasEnded } from '../../model/work/work-desk';
import type { ListRow } from '../sessions/list-layout';
import { RunningBar } from '../sessions/StateWord';
import { useAge } from '../sessions/use-age';
import { useSecondsSince } from './use-seconds-since';
import { waitsForPerson } from './work-rows';

const LINE_CLASS = 'flex h-5 min-w-0 items-center gap-2 text-label leading-label tabular-nums text-[color:var(--color-text-secondary)]';
const Square = () => <svg aria-hidden width="8" height="8" className="flex-none text-[color:var(--color-text-tertiary)]"><rect x="0.6" y="0.6" width="6.8" height="6.8" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.2" /></svg>;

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

/** The agent's state as Monitor reads it, with the one time that belongs to it. */
function SessionState({ session, nowMs }: { session: ListRow; nowMs: number }) {
  const t = useTranslations('workStatus');
  const { agent, hue } = session;
  const newest = newestStepOf(agent)?.step ?? null;
  const bar = <RunningBar hue={hue} />;
  const finishedAtMs = agent.line.kind === 'finished' ? agent.line.endedAtMs : null;
  if (waitsForPerson(session)) {
    const dot = <span aria-hidden className="size-2 flex-none rounded-full bg-current" />;
    const sinceMs = agent.ask!.sinceMs;
    return (
      <span className="flex min-w-0 items-center gap-2 text-[color:var(--color-status-warning)]">
        {sinceMs === null ? <>{dot}{t('group.needsYou')}</> : <Sentence mark={dot} text={(age) => `${t('group.needsYou')} ${t('age.for', { age })}`} sinceMs={sinceMs} nowMs={nowMs} />}
      </span>
    );
  }
  switch (agent.state) {
    case 'working':
      return newest !== null && newest.endedAtMs === null
        ? <Said mark={bar} word={t('group.working')} sinceMs={newest.startedAtMs} nowMs={nowMs} />
        : <>{bar}<span className="truncate">{t('group.working')}</span></>;
    case 'failed':
      return agent.lastSignAtMs === null ? <>{t('state.failed')}</> : (
        <span className="flex min-w-0 text-[color:var(--workshop-act-text)]"><Sentence text={(age) => t('row.failed', { age })} sinceMs={newest?.endedAtMs ?? agent.lastSignAtMs} nowMs={nowMs} /></span>
      );
    case 'quiet':
      return agent.lastSignAtMs === null ? null : <Sentence text={(age) => t('row.subagent.quiet', { age })} sinceMs={agent.lastSignAtMs} nowMs={nowMs} />;
    case 'finished':
      return finishedAtMs === null ? <span className="truncate">{t('group.finished')}</span> : <Sentence mark={<Square />} text={(age) => t('row.finished', { age })} sinceMs={finishedAtMs} nowMs={nowMs} />;
    default:
      return finishedAtMs === null ? <span className="truncate">{t('group.idle')}</span> : <Said word={t('group.idle')} sinceMs={finishedAtMs} nowMs={nowMs} />;
  }
}

/** A task's second line: what its agent does, or its branch while Monitor has not read the agent. */
export function TaskState({ task, session, endedAtMs, nowMs }: { task: StartedTask; session: ListRow | null; endedAtMs: number | null; nowMs: number }) {
  const t = useTranslations('workStatus');
  const said = () => {
    if (task.phase.is === 'making') return <Making startedAt={task.startedAt} />;
    if (session !== null && waitsForPerson(session)) return <SessionState session={session} nowMs={nowMs} />;
    if (hasEnded(task)) {
      return endedAtMs === null
        ? <><Square /><span className="truncate">{t('startWork.ended')}</span></>
        : <Sentence mark={<Square />} text={(age) => t('row.finished', { age })} sinceMs={endedAtMs} nowMs={nowMs} />;
    }
    return session ? <SessionState session={session} nowMs={nowMs} /> : <span className="truncate font-mono text-[color:var(--color-text-tertiary)]">{task.branch}</span>;
  };
  return <span data-testid="work-task-state" className={LINE_CLASS}>{said()}</span>;
}
