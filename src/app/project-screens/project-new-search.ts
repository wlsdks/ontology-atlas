import { anyText, screenSearch, type ScreenSearch } from '@/shared/lib/navigation/search-text';

const projectNewFields = { from: anyText, category: anyText, status: anyText, returnTo: anyText };

/** What the new-project address may name: a project to copy, a starting category and status, and where to return. */
export const projectNewSearch = screenSearch(projectNewFields);

export type ProjectNewSearch = ScreenSearch<typeof projectNewFields>;
