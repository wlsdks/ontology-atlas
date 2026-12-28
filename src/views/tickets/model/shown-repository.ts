import { useEffect } from 'react';

let shown: string | null = null;

/** Marks `root` as the repository whose tickets are on screen, for as long as the calling page is. */
export function useShownRepository(root: string): void {
  useEffect(() => {
    shown = root;
    return () => {
      if (shown === root) shown = null;
    };
  }, [root]);
}

/** For what was pressed after the page that offered it may have gone. */
export const isShownRepository = (root: string): boolean => shown === root;
