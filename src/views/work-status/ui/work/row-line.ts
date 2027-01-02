import type { TaskEnd } from '@/shared/contract/task-asks';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';

import type { RowStanding } from '../../model/talk/row-standing';
import type { TaskChangesRead } from '../../model/work/changes-reader';
import { hasEnded, type RowGlyph, runsElsewhere, waitsForPerson } from '@/widgets/work-monitor';
import type { ListRow } from '@/widgets/work-monitor';
import { isCalm, rowCameOf, withChecks, type RowCame } from './came/what-came';
import type { TaskSpell } from './TaskState';
import { isFolderAway, isTidiedAway, lostPlaceOf } from './use-place-words';

/** A longer command is read where it is asked: a part of it here would look like the whole. */
const MOST_LETTERS = 96;

export type AskedCommand = { is: 'whole'; words: string[] } | { is: 'long'; letters: number; note: string | null } | { is: 'unknown' };

/** The command a waiting agent asks about, as the row can show it: whole, or only how long it is. */
export function askedCommandOf({ agent: { ask } }: ListRow): AskedCommand {
  // Beside a question the last step is only what the agent did before it asked.
  const line = ask?.kind === 'atlas' ? ask.line : ask?.waitsFor === 'approval' ? ask.step?.step.line : null;
  const command = line?.full ?? '';
  const words = command.split(/\s+/).filter(Boolean);
  if (words.length === 0) return { is: 'unknown' };
  const letters = [...command].length;
  return letters > MOST_LETTERS ? { is: 'long', letters, note: line?.description || null } : { is: 'whole', words };
}

/** The marks of a row whose agent does nothing more by itself. */
const RESTING: ReadonlySet<RowGlyph | null> = new Set<RowGlyph>(['done', 'idle', 'stopped']);

/** Whether the agent rests, by the mark its row has; one that is silent, or that only its terminal tells of, may still work. */
export const isAtRest = (session: ListRow | null, task: { of: StartedTask; spell: Pick<TaskSpell, 'doing' | 'isReopened'>; stands: RowStanding | null } | null = null): boolean =>
  !waitsForPerson(session) && RESTING.has(task ? glyphOf(task.of, session, task.spell, task.stands) : glyphOf(null, session, { doing: 'rests', isReopened: false }));

const hasLeft = ({ at }: Extract<RowStanding, { is: 'untold' }>): boolean => at === 'left' || at === 'leftAtOnce';

function glyphOfStanding(stands: RowStanding): RowGlyph {
  switch (stands.is) {
    case 'failed': return 'stopped';
    case 'rests': return 'idle';
    case 'untold': return hasLeft(stands) ? 'stopped' : 'silent';
    default: return stands.is;
  }
}

/** The shape before a row that does not wait; `null` where only its terminal tells what the agent does. Its conversation says it first. */
export function glyphOf(task: StartedTask | null, session: ListRow | null, { doing, isReopened }: Pick<TaskSpell, 'doing' | 'isReopened'>, stands: RowStanding | null = null): RowGlyph | null {
  if (stands) return glyphOfStanding(stands);
  const agent = session?.agent;
  if (task?.phase.is === 'making') return 'works';
  if (task?.phase.is === 'failed') return 'stopped';
  if (task && isTidiedAway(task)) return 'idle';
  if (task && isFolderAway(task)) return 'stopped';
  // Its account is asked whether it may start.
  if (task?.account?.check?.is === 'running') return 'works';
  if (task?.isWithoutAgent && !runsElsewhere(task, session)) return 'idle';
  if (task && hasEnded(task)) return runsElsewhere(task, session) ? 'works' : 'stopped';
  if (task && doing === 'unheard') return null;
  if (task && doing !== 'rests') return 'works';
  if (!agent) return 'works';
  const { state, line } = agent;
  if (line.kind === 'ended') return 'stopped';
  // Continue opened it for nothing yet, so whatever it finished was before.
  if (isReopened && (state === 'finished' || state === 'idle')) return 'idle';
  switch (state) {
    case 'working':
      return 'works';
    case 'quiet':
      return 'silent';
    case 'failed':
      return 'stopped';
    default:
      return state === 'finished' || line.kind === 'finished' ? 'done' : 'idle';
  }
}

/** Whether the row says what is left in the worktree: its agent rests, and how it ended needs no word. */
export function saysLeft(task: StartedTask, { came, glyph, stands, isReopened }: { came: RowCame | null; glyph: RowGlyph | null; stands: RowStanding | null; isReopened: boolean }): boolean {
  if (task.phase.is !== 'ready' || task.isWithoutAgent || lostPlaceOf(task) !== null) return false;
  if (stands?.is === 'failed') return false;
  if (came !== null) return isCalm(came.says);
  if (hasEnded(task) || isReopened || (stands !== null && stands.is !== 'done' && stands.is !== 'rests')) return false;
  return glyph === 'done' || glyph === 'idle';
}

/** What came of the task, as far as its row tells it: only while its agent rests, asks nothing, and nothing is wrong with its folder. */
export function cameInRow(task: StartedTask, end: TaskEnd | undefined, { session, spell, stands, waits, isStopping }: { session: ListRow | null; spell: Pick<TaskSpell, 'doing' | 'isReopened'>; stands: RowStanding | null; waits: boolean; isStopping: boolean }, changes: TaskChangesRead | null = null): RowCame | null {
  if (!end || waits || isStopping || task.phase.is !== 'ready' || lostPlaceOf(task) !== null) return null;
  const glyph = glyphOf(task, session, spell, stands);
  if (glyph === null || glyph === 'works' || glyph === 'silent') return null;
  const came = rowCameOf(end, hasEnded(task));
  // Opened again and given nothing to do: what the person has read of it is told no more.
  return spell.isReopened && came?.isUnread !== true ? null : withChecks(came, end, changes);
}
