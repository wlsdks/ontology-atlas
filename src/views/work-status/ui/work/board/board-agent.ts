import type { RowStanding } from '../../../model/talk/row-standing';
import type { BoardAgent } from '../../../model/board/board-lines';
import type { TaskChangesRead } from '../../../model/work/changes-reader';
import type { LeftInRow } from '../../../model/work/left-to-do';
import type { WorkRow } from '@/widgets/work-monitor';
import { waitsForPerson } from '@/widgets/work-monitor';
import type { TaskAsk } from '@/shared/contract/task-asks';

import { glyphOf, isAtRest } from '../row-line';
import type { TaskSpell } from '../TaskState';
import { isFolderAway, isTidiedAway } from '../use-place-words';

/** What the Work screen knows of a row beyond the row itself. */
export interface RowReads {
  nameOf: (row: WorkRow) => string;
  spellOf: (row: WorkRow) => TaskSpell;
  standsOf: (row: WorkRow) => RowStanding | null;
  asks: readonly TaskAsk[];
  changes: TaskChangesRead | null;
  left: LeftInRow | null;
}

/** A task whose folder is gone stands in no worktree. */
export const hasWorktree = (row: WorkRow): boolean => row.kind === 'session' || !(isTidiedAway(row.task) || isFolderAway(row.task));

/** A row as the board draws it, by the same judgement as its mark in the list. */
export function boardAgentOf(row: WorkRow, { nameOf, spellOf, standsOf, asks, changes, left }: RowReads): BoardAgent {
  const task = row.kind === 'task' ? row.task : null;
  const [spell, stands] = [spellOf(row), standsOf(row)];
  const asked = asks.find((ask) => ask.task === row.key);
  const isWaiting = asked !== undefined || (stands ? stands.is === 'waits' : waitsForPerson(row.session));
  const glyph = glyphOf(task, row.session, spell, stands);
  return {
    row,
    name: nameOf(row),
    waits: isWaiting ? { sinceMs: row.session?.agent.ask?.sinceMs ?? (stands?.is === 'waits' ? stands.sinceMs : null) ?? (asked?.askedAt ? Date.parse(asked.askedAt) : null) } : null,
    goesOn: glyph === null || stands?.is === 'untold' ? null : !isAtRest(row.session, task && { of: task, spell, stands }),
    doing: task?.phase.is === 'making' ? 'starts' : spell.doing,
    hasFailed: task?.phase.is === 'failed' || stands?.is === 'failed' || row.session?.agent.state === 'failed',
    changedFiles: changes?.kind === 'read' ? changes.total.files : null,
    left,
  };
}
