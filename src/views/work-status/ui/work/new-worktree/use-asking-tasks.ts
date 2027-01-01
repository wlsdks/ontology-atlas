import { useMemo, useSyncExternalStore } from 'react';

import { pageAsks } from '@/widgets/work-monitor';


/** The tasks whose agent asks the person something; `alsoWaiting` are those the screen around knows of otherwise. */
export function useAskingTasks(alsoWaiting: readonly string[] = []): ReadonlySet<string> {
  const asks = useSyncExternalStore(pageAsks.subscribe, () => pageAsks.read().asks);
  const ids = [...new Set([...asks.map(({ task }) => task), ...alsoWaiting])].sort().join('\n');
  return useMemo(() => new Set(ids === '' ? [] : ids.split('\n')), [ids]);
}
