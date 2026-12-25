import type { StartedTask } from '@/shared/lib/started-work/started-work-link';

import { hasEnded, type AgentDoing } from '../../model/work/work-desk';
import type { ListRow } from '../sessions/list-layout';
import type { RowGlyph } from './StateGlyph';
import { runsElsewhere, waitsForPerson } from './work-rows';

/** A longer command is read where it is asked: a part of it here would look like the whole. */
const MOST_LETTERS = 96;

export type AskedCommand = { is: 'whole'; words: string[] } | { is: 'long'; letters: number } | { is: 'unknown' };

/** The command a waiting agent asks about, as the row can show it: whole, or only how long it is. */
export function askedCommandOf({ agent: { ask } }: ListRow): AskedCommand {
  // Beside a question the last step is only what the agent did before it asked.
  const line = ask?.kind === 'atlas' ? ask.line : ask?.waitsFor === 'approval' ? ask.step?.step.line : null;
  const command = line?.full ?? '';
  const words = command.split(/\s+/).filter(Boolean);
  if (words.length === 0) return { is: 'unknown' };
  const letters = [...command].length;
  return letters > MOST_LETTERS ? { is: 'long', letters } : { is: 'whole', words };
}

/** The shape before a row; `null` for an agent that has done nothing yet, which none of them says. */
export function glyphOf(task: StartedTask | null, session: ListRow | null, doing: AgentDoing): RowGlyph | null {
  const agent = session?.agent;
  if (task?.phase.is === 'making') return 'works';
  if (task?.phase.is === 'failed') return 'stopped';
  if (waitsForPerson(session)) return 'waits';
  if (task && hasEnded(task)) return runsElsewhere(task, session) ? 'works' : 'stopped';
  if (task && doing !== 'rests') return 'works';
  if (!agent) return 'works';
  const { state, line } = agent;
  switch (state) {
    case 'working':
    case 'quiet':
      return 'works';
    case 'failed':
      return 'stopped';
    default:
      return state === 'finished' || line.kind === 'finished' ? 'done' : null;
  }
}
