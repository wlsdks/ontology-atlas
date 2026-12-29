import { standsIn } from '@/features/projects-folder';
import type { WorkRow } from '@/widgets/work-monitor';

import type { TaskProject } from '../../../model/work/task-projects';

export interface ProjectGroup {
  /** The open project's folder, or the repository of tasks whose project is not open. */
  path: string;
  name: string;
  /** A task can start in it, and a terminal open. */
  isOpen: boolean;
  rows: WorkRow[];
}

/**
 * The rows under the project each belongs to. The open projects stand in their folder's order, with or without a task, and after them what
 * was started where none is open. `inFront` is the repository of an agent that was started outside Atlas. O(rows × projects).
 */
export function projectGroupsOf(rows: readonly WorkRow[], open: readonly TaskProject[], inFront: string, nameOf: (repository: string) => string): ProjectGroup[] {
  const groups = open.map(({ path, name }): ProjectGroup => ({ path, name, isOpen: true, rows: [] }));
  for (const row of rows) {
    const repository = row.kind === 'task' ? row.task.repository : inFront;
    let group = groups.find(({ path }) => standsIn(path, repository) || standsIn(repository, path));
    if (!group) groups.push((group = { path: repository, name: nameOf(repository), isOpen: false, rows: [] }));
    group.rows.push(row);
  }
  return groups;
}
