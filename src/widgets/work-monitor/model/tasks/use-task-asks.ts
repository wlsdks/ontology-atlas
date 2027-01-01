import { useSyncExternalStore } from 'react';

import type { TaskAsk } from '@/shared/contract/task-asks';

import { pageAsks } from '../ask/page-asks';

const NONE: readonly TaskAsk[] = [];
const NO_READER = () => () => {};

/** What the agents of started tasks ask now, from the list their cards answer, read only while `isAsked`. */
export function useTaskAsks(isAsked: boolean): readonly TaskAsk[] {
  const asks = () => (isAsked ? pageAsks.read().asks : NONE);
  return useSyncExternalStore(isAsked ? pageAsks.subscribe : NO_READER, asks, asks);
}
