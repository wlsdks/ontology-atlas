import { useSyncExternalStore } from 'react';

import type { Opened } from '@/shared/contract/projects-folder';

import { newsOf, readMoves, type ProjectNews } from './project-news';

export function useProjectNews(opened: Opened | null): ProjectNews | null {
  const read = useSyncExternalStore(readMoves.subscribe, readMoves.read, readMoves.read);
  return opened && newsOf(opened, read);
}
