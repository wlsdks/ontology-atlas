import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { TaskAsk } from '@/shared/contract/task-asks';
import { cn } from '@/shared/lib/cn';
import { useHasChanged } from '@/shared/motion/use-has-changed';
import { newestStepOf } from '@/shared/lib/work-status/signals/running-board';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';

import type { RowStanding } from '../../model/talk/row-standing';
import { hasEnded, isOnlyRunning, type ListRow, runsElsewhere, type SeenDoing, useAge, useTitleOf, waitsForPerson } from '@/widgets/work-monitor';
import { useAskQuestion } from '../ask/ask-words';
import { LiveStepLine } from '@/shared/ui/step-line/step-line';
import { useAgeAt } from './use-age-at';
import { useSecondsSince } from './use-seconds-since';
import { isFolderAway, lostPlaceOf, usePlaceWords } from './use-place-words';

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
function SessionLine({ session, isTask, ink, nowMs }: { session: ListRow; /** Started here; another's is told in the words its own screen uses. */ isTask: boolean; ink: string; nowMs: number }) {
  const t = useTranslations('workStatus');
  const { agent } = session;
  const newest = newestStepOf(agent)?.step ?? null;
  if (agent.line.kind === 'ended') return <Sentence text={(age) => t('row.subagent.ended', { age })} sinceMs={agent.line.endedAtMs} nowMs={nowMs} />;
  switch (agent.state) {
    case 'working':
      return newest === null ? t(isOnlyRunning(agent) ? 'startWork.runs' : 'group.working') : <LiveStepLine step={newest} room={COMMAND_ROOM} ink="secondary" className={cn(ink, '[&_code]:font-terminal [&_code]:text-code')} />;
    case 'failed':
      return <Red>{agent.lastSignAtMs === null ? t('state.failed') : <Sentence text={(age) => t('row.failed', { age })} sinceMs={newest?.endedAtMs ?? agent.lastSignAtMs} nowMs={nowMs} />}</Red>;
    case 'quiet':
      return agent.lastSignAtMs === null ? null : <Sentence text={(age) => t('row.subagent.quiet', { age })} sinceMs={agent.lastSignAtMs} nowMs={nowMs} />;
    default:
      if (agent.line.kind === 'finished' && agent.line.endedAtMs !== null) return <Sentence text={(age) => t(isTask ? 'row.finished' : 'row.answered', { age })} sinceMs={agent.line.endedAtMs} nowMs={nowMs} />;
      return t(agent.state === 'finished' ? 'group.finished' : 'group.idle');
  }
}

/** What its conversation says at its foot, in the row's words. */
function Heard({ stands, asked, step, nowMs }: { stands: RowStanding; asked: string | null; step: ReactNode; nowMs: number }) {
  const t = useTranslations('workStatus');
  const titleOf = useTitleOf();
  const ageAt = useAgeAt();
  switch (stands.is) {
    case 'works': return step ?? t('group.working');
    case 'waits': if (stands.told) return <span className="text-[color:var(--color-status-warning)]">{t(`otherAgents.waits.${stands.told}`)}</span>;
      return <span className="text-[color:var(--color-status-warning)]">{stands.ask ? titleOf(stands.ask, true) : (asked ?? t('conversation.inTerminal'))}</span>;
    case 'done': return <Sentence text={(age) => t('row.finished', { age })} sinceMs={stands.atMs} nowMs={nowMs} />;
    case 'failed': return <Red>{stands.atMs === null ? t('state.failed') : <Sentence text={(age) => t('row.failed', { age })} sinceMs={stands.atMs} nowMs={nowMs} />}</Red>;
    case 'rests': return t('group.idle');
    case 'untold':
      switch (stands.at) {
        case 'begins': return t('startWork.lookThere');
        case 'leftAtOnce': return <Red>{t('startWork.notStarted')}</Red>;
        case 'left': return t('otherAgents.left');
        case 'runs': return t('otherAgents.untold');
      }
    case 'stopped': return stands.atMs === null ? t('startWork.stopped') : t('startWork.stoppedAgo', { age: ageAt(stands.atMs, nowMs) });
  }
}

/** What its words follow, so that they turn with it and not with each new age. */
const turnOf = (stands: RowStanding | null): string => (stands === null ? '' : `${stands.is} ${stands.is === 'untold' ? stands.at : stands.is === 'waits' ? (stands.told ?? '') : ''}`);

/** A row's second line, 16px high: the question it waits with, what its agent does, or its branch while Monitor has not read the agent. */
export function TaskState({ task, session, ask, chosen, isStopping, isRemoving, stayedListed, isNotDeleted, endedAtMs, spell, stands, nowMs }: { task: StartedTask | null; session: ListRow | null; ask: TaskAsk | null; chosen: boolean; isStopping: boolean; isRemoving: boolean; stayedListed: boolean; isNotDeleted: boolean; endedAtMs: number | null; spell: TaskSpell; stands: RowStanding | null; nowMs: number }) {
  const t = useTranslations('workStatus');
  const titleOf = useTitleOf();
  const question = useAskQuestion(t('startWork.answerThere'));
  const placeWords = usePlaceWords();
  const turn = turnOf(stands);
  const hasTurned = useHasChanged(turn);
  const ink = chosen ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-tertiary)]';
  const elsewhere = task && runsElsewhere(task, session) ? session : null;
  const isAtRest = session?.agent.state === 'finished' || session?.agent.state === 'idle';
  const said = () => {
    if (stayedListed) return t('startWork.stayedListed');
    if (isRemoving) return t('removal.removing');
    if (isNotDeleted) return t('removal.notDeleted');
    if (isStopping) return t('startWork.stopping');
    if (task?.phase.is === 'failed') return <Red>{t('startWork.notStarted')}</Red>;
    if (task?.phase.is === 'making') return <Making startedAt={task.startedAt} />;
    if (stands) return <Heard stands={stands} asked={ask ? titleOf(ask, true) : waitsForPerson(session) ? question(session.agent.ask!) : null} step={session?.agent.state === 'working' && !isOnlyRunning(session.agent) ? <SessionLine session={session} isTask={task !== null} ink={ink} nowMs={nowMs} /> : null} nowMs={nowMs} />;
    // A request that waits here is told at once, up to ten seconds before Claude Code's own list tells of it.
    if (ask) return <span className="text-[color:var(--color-status-warning)]">{titleOf(ask, true)}</span>;
    if (waitsForPerson(session)) return <span className="text-[color:var(--color-status-warning)]">{question(session.agent.ask!)}</span>;
    const lost = task && (hasEnded(task) || isFolderAway(task)) ? lostPlaceOf(task) : null;
    if (task && lost) return placeWords(task, lost).short;
    if (task?.isWithoutAgent && !elsewhere) return t('startWork.terminalOnly');
    if (task && hasEnded(task)) {
      // Its program runs on, so one that rests has not finished.
      if (elsewhere) return elsewhere.agent.state === 'working' ? <SessionLine session={elsewhere} isTask ink={ink} nowMs={nowMs} /> : t('startWork.runs');
      const check = task.account?.check;
      if (check?.is === 'running') return t('taskAccount.checking');
      if ((check?.is === 'refused' && task.holdsMessage) || (task.rules?.refused && task.rules.refused !== 'copyChanged') || task.fromEarlierRun === 'noAgentOpened') return <Red>{t('startWork.notStarted')}</Red>;
      return endedAtMs === null ? t('startWork.stopped') : <Sentence text={(age) => t('row.finished', { age })} sinceMs={endedAtMs} nowMs={nowMs} />;
    }
    if (task && spell.doing === 'starts') return t('startWork.starting');
    if (task && spell.doing === 'unheard') return t('startWork.lookThere');
    if (task && spell.doing === 'runs') return t('startWork.runs');
    if (spell.isReopened && isAtRest) return t('group.idle');
    return session ? <SessionLine session={session} isTask={task !== null} ink={ink} nowMs={nowMs} /> : <span className="font-terminal text-code">{task?.branch}</span>;
  };
  return <span key={turn} data-testid="work-task-state" className={cn('block h-4 truncate text-label leading-label tabular-nums', ink, hasTurned && 'motion-swap-in')}>{said()}</span>;
}
