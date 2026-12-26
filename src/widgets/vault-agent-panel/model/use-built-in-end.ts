import { useMemo, useSyncExternalStore } from 'react';

import type { TurnErrorCode } from '@/shared/lib/llm-connection/agent-turn-protocol';

import { conversations } from './conversation-store';
import { isTurnErrorCode } from './turn-error';

/** How the built-in agent's last turn in a folder ended. */
export interface BuiltInEnd {
  key: string;
  status: 'done' | 'failed' | 'aborted';
  /** What the runner named, for a turn that failed. */
  code: TurnErrorCode | null;
}

/** The end of the last turn, also of one that went on while its panel was hidden; null while it runs and before the first. */
export function useBuiltInEnd(folder: string | null): BuiltInEnd | null {
  const { id, turns, runStartedAt } = useSyncExternalStore(conversations.subscribe, () => conversations.read(folder), () => conversations.read(null));
  const last = runStartedAt === null ? turns.at(-1) : undefined;
  const key = last && `${id}:${last.id}`;
  const status = last?.status;
  const told = last?.events.findLast((event) => event.kind === 'notice')?.code;
  const code = status === 'failed' && told !== undefined && isTurnErrorCode(told) ? told : null;
  return useMemo(() => (key === undefined || status === undefined || status === 'sending' || status === 'running' ? null : { key, status, code }), [key, status, code]);
}
