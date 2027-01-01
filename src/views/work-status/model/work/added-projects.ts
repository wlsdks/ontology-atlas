import { standsIn } from '@/features/projects-folder';

import { keptPaths } from '@/shared/lib/preferences/preference-storage/kept-list';

/** The projects the person put in the list of Work themselves, beside those that are open. */
export const addedProjects = keptPaths('work-list-added');

/** Whether the two are one project to the list, as a folder of a repository is the repository's. */
export const isSameProject = (a: string, b: string): boolean => standsIn(a, b) || standsIn(b, a);
