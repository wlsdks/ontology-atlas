import type { TaskEnd } from '@/shared/contract/task-asks';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { hasEnded, type ListRow } from '@/widgets/work-monitor';

import type { RowStanding } from '../../../../model/talk/row-standing';
import type { TaskRest } from '../../../../model/work/put-away';
import type { RowCame } from '../../came/what-came';
import { isAtRest } from '../../row-line';
import type { TaskSpell } from '../../TaskState';

export interface RowFacts {
  task: StartedTask;
  session: ListRow | null;
  spell: TaskSpell;
  stands: RowStanding | null;
  came: RowCame | null;
  end: TaskEnd | undefined;
  /** When this page saw its agent gone. */
  seenGoneAtMs: number | null;
  /** An agent asks in it, it is being ended, or a command runs in it beside the agent. */
  isBusy: boolean;
}

/** Nothing opened an agent in it, which its row says in red. */
const wasNotStarted = ({ phase, account, rules, fromEarlierRun }: StartedTask): boolean =>
  phase.is === 'failed' || account?.check?.is === 'refused' || (rules?.refused != null && rules.refused !== 'copyChanged') || fromEarlierRun === 'noAgentOpened';

/** Its agent finished, and the person has not turned to it since. */
export const isUnseen = ({ task, session, spell, came }: Pick<RowFacts, 'task' | 'session' | 'spell' | 'came'>): boolean =>
  came ? came.isUnread : !hasEnded(task) && spell.doing === 'rests' && !spell.isReopened && session?.agent.state === 'finished';

/** `null` where it does not rest. */
export function restOfRow({ isBusy, ...facts }: RowFacts): TaskRest | null {
  const { task, session, spell, stands, came, end, seenGoneAtMs } = facts;
  if (isBusy || !isAtRest(session, { of: task, spell, stands })) return null;
  const wasCutOff = came ? came.isUnread && came.glyph !== 'done' : stands?.is === 'failed' || session?.agent.state === 'failed';
  const failed = stands?.is === 'failed' || came?.says?.is === 'failed' || came?.says?.is === 'failed-at' || (stands === null && session?.agent.state === 'failed');
  return { failed, endedAtMs: endedAtOf(end) ?? spokenEndOf(stands) ?? (session?.agent.line.kind === 'finished' ? session.agent.line.endedAtMs : null) ?? seenGoneAtMs, isUnread: isUnseen(facts), wentWrong: wasNotStarted(task) || wasCutOff };
}

const spokenEndOf = (stands: RowStanding | null): number | null => (stands !== null && 'atMs' in stands ? stands.atMs : null);

function endedAtOf(end: TaskEnd | undefined): number | null {
  const last = end && (end.came.since === 'went-on' ? end.came.lastEnded : end.came);
  return last ? Date.parse(last.at) : null;
}
