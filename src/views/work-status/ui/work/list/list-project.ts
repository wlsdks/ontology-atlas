import { addedProjects, isSameProject } from '../../../model/work/added-projects';
import type { TaskProjects } from '../../../model/work/task-projects';
import { hiddenProjects } from './list-view';

/** Puts a picked folder in the list and says which project it is there: one that is listed already comes back into sight, as does the project of a folder inside it. */
export function listProject(picked: string, root: string, projects: TaskProjects | null): string {
  const there = projects ? projects.open.find(({ path }) => isSameProject(path, picked))?.path : isSameProject(root, picked) ? root : undefined;
  if (there === undefined) addedProjects.add(picked);
  hiddenProjects.remove(there ?? picked);
  return there ?? picked;
}
