import { useEffect, useRef } from 'react';

import type { TalkEvent } from '@/features/agent-talk';
import { useLatestRef } from '@/shared/lib/use-latest-ref';

import type { SessionState } from '../chat-panel-props';

type TalkSessionStatus = SessionState['status'];

/**
 * How a turn ended: `answered` when the agent finished, `stopped` when the person or the host stopped
 * it, `failed` when the agent exited or failed, at its start or mid-turn. `agentText` is what the agent
 * wrote in that turn, for a host that reads a result line from it.
 */
export interface TalkTurnEnd {
  ended: 'answered' | 'stopped' | 'failed';
  agentText: string;
  /** The panel itself broke, so nothing connects again by itself. */
  panelGone?: true;
}

/** The agent's words since the person's last turn. */
export function agentTextOfLastTurn(events: readonly TalkEvent[]): string {
  let start = events.length;
  while (start > 0 && events[start - 1]!.kind !== 'user') start -= 1;
  return events
    .slice(start)
    .flatMap((event) => (event.kind === 'agent' ? [event.text] : []))
    .join('\n');
}

/**
 * Tells `onTurnEnded` once per turn that leaves `thinking`, and once when the session fails or exits
 * without one, so a host that sent the turn learns it is over without reading the transcript.
 */
export function useTurnEnd({
  status,
  events,
  stopping,
  onTurnEnded,
}: {
  status: TalkSessionStatus;
  events: readonly TalkEvent[];
  stopping: boolean;
  onTurnEnded?: (end: TalkTurnEnd) => void;
}): void {
  const report = useLatestRef(onTurnEnded);
  const eventsRef = useLatestRef(events);
  const was = useRef<{ status: TalkSessionStatus; stopping: boolean }>({ status, stopping });
  useEffect(() => {
    const before = was.current;
    was.current = { status, stopping: status === 'thinking' ? before.stopping || stopping : false };
    if (before.status === status) return;
    const failed = status === 'error' || status === 'exited';
    if (before.status !== 'thinking' && !failed) return;
    // An error that then exits is one failure.
    if (failed && (before.status === 'error' || before.status === 'exited')) return;
    const ended: TalkTurnEnd['ended'] = failed ? 'failed' : before.stopping ? 'stopped' : 'answered';
    report.current?.({ ended, agentText: agentTextOfLastTurn(eventsRef.current) });
  }, [status, stopping, report, eventsRef]);
}
