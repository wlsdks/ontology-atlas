import type { StartedTask } from '@/shared/lib/started-work/started-work-link';

import type { RowStanding } from '../../model/talk/row-standing';
import { hasEnded } from '../../model/work/work-desk';
import type { ListRow } from '../sessions/list-layout';
import type { RowGlyph } from './StateGlyph';
import type { TaskSpell } from './TaskState';
import { isFolderAway } from './use-place-words';
import { runsElsewhere } from './work-rows';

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

/** The shape before a row that does not wait; `null` where only its terminal tells what the agent does. Its open conversation says it first. */
export function glyphOf(task: StartedTask | null, session: ListRow | null, { doing, isReopened }: Pick<TaskSpell, 'doing' | 'isReopened'>, stands: RowStanding | null = null): RowGlyph | null {
  if (stands) return stands.is === 'failed' ? 'stopped' : stands.is;
  const agent = session?.agent;
  if (task?.phase.is === 'making') return 'works';
  if (task?.phase.is === 'failed') return 'stopped';
  if (task && isFolderAway(task)) return 'stopped';
  // Its account is asked whether it may start.
  if (task?.account?.check?.is === 'running') return 'works';
  if (task && hasEnded(task)) return runsElsewhere(task, session) ? 'works' : 'stopped';
  if (task && doing === 'unheard') return null;
  if (task && doing !== 'rests') return 'works';
  if (!agent) return 'works';
  const { state, line } = agent;
  // Continue opened it for nothing yet, so whatever it finished was before.
  if (isReopened && (state === 'finished' || state === 'idle')) return 'idle';
  switch (state) {
    case 'working':
    case 'quiet':
      return 'works';
    case 'failed':
      return 'stopped';
    default:
      return state === 'finished' || line.kind === 'finished' ? 'done' : 'idle';
  }
}
