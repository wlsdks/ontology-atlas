/** A concept by its title; one the map does not have is called by the end of its slug. */
export const titleOfSlug = (titles: ReadonlyMap<string, string>, slug: string, otherwise = slug.slice(slug.lastIndexOf('/') + 1)): string => titles.get(slug) ?? otherwise;
