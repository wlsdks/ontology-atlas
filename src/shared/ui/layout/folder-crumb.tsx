import { createContext, useContext, type ReactNode } from 'react';

/**
 * The open folder's switcher, which every title bar draws after the page's name. The shell owns it (a
 * feature, and the New steps it opens are a widget), while the title bar is a shared primitive: the shell
 * hands the switcher down through this context. Without a provider, as on the website's film of the app,
 * no crumb is drawn.
 */
export const FolderCrumbContext = createContext<ReactNode>(null);

export function useFolderCrumb(): ReactNode {
  return useContext(FolderCrumbContext);
}
