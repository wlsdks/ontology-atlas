import { definePreference } from '@/shared/lib/preferences/preference-storage/define-preference';
import { onOffPreference } from '@/shared/lib/preferences/preference-storage/on-off-preference';

import { keptPaths } from '../../../model/work/kept-paths';

export const listGrouping = definePreference<'project' | 'state'>({ key: 'work-list-grouping', values: ['project', 'state'], fallback: 'project' });
export const listShowsResting = onOffPreference('work-list-resting', true);
export const listShowsOutside = onOffPreference('work-list-outside', true);

/** In what order tasks stand under their project: who waits for the person first, or from the newest, where a row never moves by itself. */
export const taskOrder = definePreference<'waiting' | 'newest'>({ key: 'work-list-task-order', values: ['waiting', 'newest'], fallback: 'waiting' });

/** The projects whose rows are folded away under their name. */
export const foldedProjects = keptPaths('work-list-folded');
/** The order the person gave the projects. One that is not in it stands after them, in its folder's order. */
export const projectOrder = keptPaths('work-list-project-order');
/** The projects the person took out of the list. */
export const hiddenProjects = keptPaths('work-list-hidden');
