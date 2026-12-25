import { useSyncExternalStore, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { newestStepOf } from '@/shared/lib/work-status/signals/running-board';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';

import { hasEnded } from '../../model/work/work-desk';
import { useAskQuestion } from '../ask/ask-words';
import type { ListRow } from '../sessions/list-layout';
import { LiveStepLine } from '../sessions/StepLine';
import { useAge } from '../sessions/use-age';
import { useTitleOf } from './answer/asked-words';
import { pageAsks } from './answer/page-asks';
import { useSecondsSince } from './use-seconds-since';
import { isFolderAway, lostPlaceOf, usePlaceWords } from './use-place-words';
import { runsElsewhere, waitsForPerson, type SeenDoing } from './work-rows';

/** Letters of the code face, 6px each, that the line has room for. */
const COMMAND_ROOM = 32;

function Sentence({ text, sinceMs, nowMs }: { text: (age: string) => string; sinceMs: number; nowMs: number }) {
  return text(useAge(sinceMs, nowMs).words);
}

function Making({ startedAt }: { startedAt: number }) {
  const t = useTranslations('workStatus.startWork');
  return t('making', { seconds: useSecondsSince(startedAt) });
}

/** What the task's agent does and as far as this screen can tell. */
export interface TaskSpell {
  doing: SeenDoing;
  /** Continue opened it, and it was given nothing to do yet. */
  isReopened: boolean;
}

const Red = ({ children }: { children: ReactNode }) => <span className="text-[color:var(--workshop-act-text)]">{children}</span>;

/** What Monitor reads of the agent: the command it runs, or when it came to rest. */
function SessionLine({ session, ink, nowMs }: { session: ListRow; ink: string; nowMs: number }) {
  const t = useTranslations('workStatus');
  const { agent } = session;
  const newest = newestStepOf(agent)?.step ?? null;
  switch (agent.state) {
    case 'working':
      return newest === null ? t('group.working') : <LiveStepLine step={newest} room={COMMAND_ROOM} ink="secondary" className={cn(ink, '[&_code]:font-terminal [&_code]:text-code')} />;
    case 'failed':
      return <Red>{agent.lastSignAtMs === null ? t('state.failed') : <Sentence text={(age) => t('row.failed', { age })} sinceMs={newest?.endedAtMs ?? agent.lastSignAtMs} nowMs={nowMs} />}</Red>;
    case 'quiet':
      return agent.lastSignAtMs === null ? null : <Sentence text={(age) => t('row.subagent.quiet', { age })} sinceMs={agent.lastSignAtMs} nowMs={nowMs} />;
    default:
      if (agent.line.kind === 'finished' && agent.line.endedAtMs !== null) return <Sentence text={(age) => t('row.finished', { age })} sinceMs={agent.line.endedAtMs} nowMs={nowMs} />;
      return t(agent.state === 'finished' ? 'group.finished' : 'group.idle');
  }
}

/** A row's second line, 16px high: the question it waits with, what its agent does, or its branch while Monitor has not read the agent. */
export function TaskState({ task, session, chosen, isStopping, stayedListed, endedAtMs, spell, nowMs }: { task: StartedTask | null; session: ListRow | null; chosen: boolean; isStopping: boolean; stayedListed: boolean; endedAtMs: number | null; spell: TaskSpell; nowMs: number }) {
  const t = useTranslations('workStatus');
  const titleOf = useTitleOf();
  // What Atlas can show of a request stands in place of where to look for it.
  const { asks } = useSyncExternalStore(pageAsks.subscribe, pageAsks.read, pageAsks.read);
  const ask = task && asks.find((one) => one.task === task.id);
  const question = useAskQuestion(ask ? titleOf(ask, true) : t('startWork.answerThere'));
  const placeWords = usePlaceWords();
  const ink = chosen ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-tertiary)]';
  const elsewhere = task && runsElsewhere(task, session) ? session : null;
  const isAtRest = session?.agent.state === 'finished' || session?.agent.state === 'idle';
  const said = () => {
    if (stayedListed) return t('startWork.stayedListed');
    if (isStopping) return t('startWork.stopping');
    if (task?.phase.is === 'failed') return <Red>{t('startWork.notStarted')}</Red>;
    if (task?.phase.is === 'making') return <Making startedAt={task.startedAt} />;
    if (waitsForPerson(session)) return <span className="text-[color:var(--color-text-primary)]">{question(session.agent.ask!)}</span>;
    const lost = task && (hasEnded(task) || isFolderAway(task)) ? lostPlaceOf(task) : null;
    if (task && lost) return placeWords(task, lost).short;
    if (task && hasEnded(task)) {
      // Its program runs on, so one that rests has not finished.
      if (elsewhere) return elsewhere.agent.state === 'working' ? <SessionLine session={elsewhere} ink={ink} nowMs={nowMs} /> : t('startWork.runs');
      const check = task.account?.check;
      if (check?.is === 'running') return t('taskAccount.checking');
      if ((check?.is === 'refused' && task.holdsMessage) || task.fromEarlierRun === 'noAgentOpened') return <Red>{t('startWork.notStarted')}</Red>;
      return endedAtMs === null ? t('startWork.stopped') : <Sentence text={(age) => t('row.finished', { age })} sinceMs={endedAtMs} nowMs={nowMs} />;
    }
    if (task && spell.doing === 'starts') return t('startWork.starting');
    if (task && spell.doing === 'unheard') return ask ? titleOf(ask, true) : t('startWork.lookThere');
    if (task && spell.doing === 'runs') return t('startWork.runs');
    if (spell.isReopened && isAtRest) return t('group.idle');
    return session ? <SessionLine session={session} ink={ink} nowMs={nowMs} /> : <span className="font-terminal text-code">{task?.branch}</span>;
  };
  return <span data-testid="work-task-state" className={cn('block h-4 truncate text-label leading-label tabular-nums', ink)}>{said()}</span>;
}
