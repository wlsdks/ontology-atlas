import { useMemo, useSyncExternalStore } from 'react';

import { conversations } from './conversation-store';

/** How the built-in agent's last turn in a folder ended. */
export interface BuiltInEnd {
  key: string;
  failed: boolean;
}

/** The end of the last turn, also of one that went on while its panel was hidden; null while it runs and before the first. */
export function useBuiltInEnd(folder: string | null): BuiltInEnd | null {
  const { id, turns, runStartedAt } = useSyncExternalStore(conversations.subscribe, () => conversations.read(folder), () => conversations.read(null));
  const last = runStartedAt === null ? turns.at(-1) : undefined;
  const key = last && `${id}:${last.id}`;
  const failed = last?.status !== 'done';
  return useMemo(() => (key === undefined ? null : { key, failed }), [key, failed]);
}
