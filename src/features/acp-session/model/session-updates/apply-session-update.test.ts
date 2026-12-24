import { describe, expect, it, vi } from 'vitest';

import type { AcpEvent } from '../conversation/acp-events';
import { applySessionUpdate, type SessionUpdateTargets } from './apply-session-update';

function rowAfterFailure(cancelRequested: boolean): AcpEvent {
  let events: AcpEvent[] = [{ kind: 'tool', id: 'call', title: 'Edit', toolKind: 'edit', status: 'in_progress', rawInput: {} }];
  const settled = vi.fn();
  applySessionUpdate({ sessionUpdate: 'tool_call_update', toolCallId: 'call', status: 'failed' }, { sessionId: 's' }, {
    sessionIdRef: { current: 's' },
    replayRef: { current: null },
    activeTurnRef: { current: { cancelRequested } },
    onToolSettledRef: { current: settled },
    approvedOntologyWriteRef: { current: null },
    approvedReceiptsRef: { current: new Map() },
    allowedCallsRef: { current: new Map() },
    setLastTurnUpdateAt: vi.fn(),
    updateEvents: (update: (previous: AcpEvent[]) => AcpEvent[]) => { events = update(events); },
  } as unknown as SessionUpdateTargets);
  expect(settled).toHaveBeenCalledWith('call', 'failed');
  return events[0]!;
}

describe('a tool call that ends as failed', () => {
  it('reads as stopped when the person had stopped the turn', () => {
    expect(rowAfterFailure(true)).toMatchObject({ status: 'cancelled' });
  });

  it('reads as failed otherwise', () => {
    expect(rowAfterFailure(false)).toMatchObject({ status: 'failed' });
  });
});
