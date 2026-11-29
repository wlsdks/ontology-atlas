import { anyText, oneOf, screenSearch, type ScreenSearch } from '@/shared/lib/navigation/search-text';

const projectFallbackFields = { slug: anyText, mode: oneOf(['edit']), returnTo: anyText, saved: oneOf(['1']) };

/** The project, the mode, the return address and the saved notice a fallback address carries. */
export const projectFallbackSearch = screenSearch(projectFallbackFields);

export type ProjectFallbackSearch = ScreenSearch<typeof projectFallbackFields>;
