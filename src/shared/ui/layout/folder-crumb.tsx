import { createContext, useContext, type ReactNode } from 'react';

/**
 * Where the open folder's switcher stands: the start of a page's title bar, the leading chip of
 * a map's top chrome, which has no title bar, or the first segment of a chrome bar (`ChromeGroup`).
 */
export type FolderCrumbPlace = 'bar' | 'map' | 'segment';

/**
 * The shell owns the folder switcher (a feature, and the New steps it opens are a widget), while
 * the title bar is a shared primitive: the shell hands the switcher down through this context.
 * Without a provider, as on the website's film of the app, no crumb is drawn.
 */
export const FolderCrumbContext = createContext<((place: FolderCrumbPlace) => ReactNode) | null>(null);

export function useFolderCrumb(place: FolderCrumbPlace): ReactNode {
  return useContext(FolderCrumbContext)?.(place) ?? null;
}
