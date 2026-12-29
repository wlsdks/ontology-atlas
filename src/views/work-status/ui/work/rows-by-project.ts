import type { WorkRow } from '@/widgets/work-monitor';

export interface ProjectRows {
  /** The repository its tasks work in. */
  repository: string;
  rows: WorkRow[];
}

/**
 * The rows under the project each belongs to. A project stands where its first row stood, so one whose agent waits comes first. `inFront`
 * is the repository of an agent that was started outside Atlas. O(rows).
 */
export function rowsByProject(rows: readonly WorkRow[], inFront: string): ProjectRows[] {
  const projects = new Map<string, WorkRow[]>();
  for (const row of rows) {
    const repository = row.kind === 'task' ? row.task.repository : inFront;
    const of = projects.get(repository);
    if (of) of.push(row);
    else projects.set(repository, [row]);
  }
  return [...projects].map(([repository, of]) => ({ repository, rows: of }));
}
