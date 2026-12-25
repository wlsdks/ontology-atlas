import type { Project } from '@/shared/contract/projects-folder';

/** What the person ticked or unticked, by path; any other row is ticked as the look says. */
export type Ticks = ReadonlyMap<string, boolean>;

export const NO_TICKS: Ticks = new Map();

/** One whose files are only in the cloud is not opened until they are here. */
export const isTicked = (ticks: Ticks, project: Project): boolean => project.isHere && (ticks.get(project.path) ?? project.isTicked);

export function tick(ticks: Ticks, projects: readonly Project[], isOn: boolean): Ticks {
  const next = new Map(ticks);
  for (const project of projects) next.set(project.path, isOn);
  return next;
}
