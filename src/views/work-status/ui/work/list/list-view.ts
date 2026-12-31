import { definePreference } from '@/shared/lib/preferences/preference-storage/define-preference';
import { onOffPreference } from '@/shared/lib/preferences/preference-storage/on-off-preference';

import { keptList, keptPaths, isPaths } from '../../../model/work/kept-paths';
import type { PutAwayAfter } from '../../../model/work/put-away';
import type { ProjectFolder } from './project-folders';

export const listGrouping = definePreference<'project' | 'state'>({ key: 'work-list-grouping', values: ['project', 'state'], fallback: 'project' });
/** How long after its end a task goes into its project's line of resting ones. */
export const putAwayAfter = definePreference<PutAwayAfter>({ key: 'work-list-put-away-after', values: ['30m', '1h', '3h', '1d', 'never'], fallback: '1h' });
export const listShowsOutside = onOffPreference('work-list-outside', true);

/** In what order tasks stand under their project: who waits for the person first, or from the newest, where a row never moves by itself. */
export const taskOrder = definePreference<'waiting' | 'newest'>({ key: 'work-list-task-order', values: ['waiting', 'newest'], fallback: 'waiting' });

const isFolder = (kept: unknown): kept is ProjectFolder => {
  if (typeof kept !== 'object' || kept === null) return false;
  const { id, name, projects } = kept as Record<string, unknown>;
  return typeof id === 'string' && typeof name === 'string' && isPaths(projects);
};
const areFolders = (kept: unknown): kept is readonly ProjectFolder[] => Array.isArray(kept) && kept.every(isFolder);

/** The projects whose rows are folded away under their name, and the folders whose projects are. */
export const foldedProjects = keptPaths('work-list-folded');
/** The order the person gave the projects. One that is not in it stands after them, in its folder's order. */
export const projectOrder = keptPaths('work-list-project-order');
/** The projects the person took out of the list. */
export const hiddenProjects = keptPaths('work-list-hidden');
/** The projects whose line of resting tasks stands open, and `STATE_LINE` for the one of a list grouped by state. */
export const openRestLines = keptPaths('work-list-open-rests');
export const STATE_LINE = 'state:rests';
/** The tasks the person keeps in the list, by each of their names. */
export const tasksKeptInList = keptPaths('work-list-kept-tasks');
/** The folders the person sorts projects into. */
export const projectFolders = keptList('work-list-project-folders', areFolders);
