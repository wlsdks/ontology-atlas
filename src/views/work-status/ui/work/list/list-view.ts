import { definePreference } from '@/shared/lib/preferences/preference-storage/define-preference';
import { keptPaths } from '@/shared/lib/preferences/preference-storage/kept-list';
import { onOffPreference } from '@/shared/lib/preferences/preference-storage/on-off-preference';

import type { PutAwayAfter } from '../../../model/work/put-away';

export const listGrouping = definePreference<'project' | 'state'>({ key: 'work-list-grouping', values: ['project', 'state'], fallback: 'project' });
/** How long after its end a task goes into its project's line of resting ones. */
export const putAwayAfter = definePreference<PutAwayAfter>({ key: 'work-list-put-away-after', values: ['30m', '1h', '3h', '1d', 'never'], fallback: '1h' });
export const listShowsOutside = onOffPreference('work-list-outside', true);

/** In what order tasks stand under their project: who waits for the person first, or from the newest, where a row never moves by itself. */
export const taskOrder = definePreference<'waiting' | 'newest'>({ key: 'work-list-task-order', values: ['waiting', 'newest'], fallback: 'waiting' });

/** The projects whose rows are folded away under their name. */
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
