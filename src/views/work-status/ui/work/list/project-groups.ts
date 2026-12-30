import { standsIn } from '@/features/projects-folder';
import type { ListRow, WorkRow } from '@/widgets/work-monitor';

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
 * was started where none is open. `placeOf` is where an agent works that is no task's. O(rows × projects).
 */
export function projectGroupsOf(rows: readonly WorkRow[], open: readonly TaskProject[], placeOf: (session: ListRow) => string, nameOf: (repository: string) => string): ProjectGroup[] {
  const groups = open.map(({ path, name }): ProjectGroup => ({ path, name, isOpen: true, rows: [] }));
  for (const row of rows) {
    const repository = row.kind === 'task' ? row.task.repository : placeOf(row.session);
    let group = groups.find(({ path }) => standsIn(path, repository) || standsIn(repository, path));
    if (!group) groups.push((group = { path: repository, name: nameOf(repository), isOpen: false, rows: [] }));
    group.rows.push(row);
  }
  return groups;
}

/** `groups` in the person's own order; one they never moved keeps its place after those. */
export function inOwnOrder(groups: readonly ProjectGroup[], order: readonly string[]): ProjectGroup[] {
  const place = new Map(order.map((path, index) => [path, index]));
  return groups.toSorted((a, b) => (place.get(a.path) ?? order.length) - (place.get(b.path) ?? order.length));
}
