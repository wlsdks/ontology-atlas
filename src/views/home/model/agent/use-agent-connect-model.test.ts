import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { heartbeatStatus } from '@/tests/helpers/agent-heartbeat';

import { useAgentConnectModel } from './use-agent-connect-model';

describe('agent connection state', () => {
  it('none when the heartbeat is missing or damaged', () => {
    expect(
      renderHook(() => useAgentConnectModel({ agentActivityStatus: null })).result.current.status,
    ).toEqual({ kind: 'none' });

    expect(
      renderHook(() =>
        useAgentConnectModel({
          agentActivityStatus: { kind: 'damaged' },
        }),
      ).result.current.status,
    ).toEqual({ kind: 'none' });
  });

  it('stale for an old heartbeat', () => {
    expect(
      renderHook(() =>
        useAgentConnectModel({
          agentActivityStatus: heartbeatStatus({}, true),
        }),
      ).result.current.status,
    ).toEqual({ kind: 'stale' });
  });

  it('connected when alive', () => {
    expect(
      renderHook(() =>
        useAgentConnectModel({
          agentActivityStatus: heartbeatStatus(),
        }),
      ).result.current.status,
    ).toEqual({ kind: 'connected' });
  });
});
