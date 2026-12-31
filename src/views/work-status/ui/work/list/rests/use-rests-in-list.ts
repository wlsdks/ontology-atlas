import { useEffect, type RefObject } from 'react';

import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { hasEnded, type WorkRow } from '@/widgets/work-monitor';

import type { TaskRest } from '../../../../model/work/put-away';
import { isKeptInList, ofTasksThere, withKept } from '../../../../model/work/tasks-kept-in-list';
import { openRestLines, tasksKeptInList } from '../list-view';
import { usePutAway, type PutAwayParts } from './use-put-away';
import { usePutAwayMotion } from './use-put-away-motion';

interface RestsInListParts extends Pick<PutAwayParts, 'chosen' | 'held' | 'nowMs' | 'isRead' | 'areEndsTold'> {
  pane: RefObject<HTMLElement | null>;
  rows: readonly WorkRow[];
  restOf: (row: WorkRow) => TaskRest | null;
  /** It has a word of its own. */
  hasToStand: (row: WorkRow) => boolean;
  /** The line a task would stand in, and the rows that share it. */
  lineOf: (key: string) => { name: string; rows: readonly WorkRow[] };
}

/** Which tasks of the list are put away. Asked for before the rows glide: they stand where they stood as a move's first frame is drawn. */
export function useRestsInList({ pane, rows, restOf, hasToStand, lineOf, ...parts }: RestsInListParts) {
  const kept = tasksKeptInList.use();
  const tasks = rows.flatMap((row) => (row.kind === 'task' ? [row.task] : []));
  const rests = new Map(rows.flatMap((row) => {
    const rest = row.kind === 'task' ? restOf(row) : null;
    return rest ? [[row.key, rest] as const] : [];
  }));
  const standing = new Set(rows.filter((row) => hasToStand(row) || (row.kind === 'task' && isKeptInList(kept, row.task))).map(({ key }) => key));
  const openLines = openRestLines.use();
  // One alone stands as a low row, which no line closes over.
  const isSeenInLine = (key: string, inLine: readonly string[]) => {
    const line = lineOf(key);
    return openLines.includes(line.name) || line.rows.filter((row) => inLine.includes(row.key)).length === 1;
  };
  const { away, move } = usePutAway({ ...parts, rests, standing, isSeenInLine, listed: new Set(tasks.map(({ id }) => id)), ended: new Set(tasks.filter(hasEnded).map(({ id }) => id)) });
  usePutAwayMotion(pane, move);
  useEffect(() => {
    const there = ofTasksThere(kept, tasks);
    if (parts.isRead && there !== kept) tasksKeptInList.write(there);
  });
  const isAway = ({ key }: Pick<WorkRow, 'key'>) => away.includes(key);
  return {
    rests,
    move,
    openLines,
    isAway,
    /** One on its way to the line keeps its place until it is there. */
    standsInList: (row: WorkRow) => !isAway(row) || (move?.phase === 'leaves' && move.keys.includes(row.key)),
    placeOf: (task: StartedTask) => (isKeptInList(kept, task) ? 'kept' as const : isAway({ key: task.id }) ? 'away' as const : null),
    keep: (task: StartedTask, stays: boolean) => tasksKeptInList.write(withKept(kept, task, stays)),
  };
}
