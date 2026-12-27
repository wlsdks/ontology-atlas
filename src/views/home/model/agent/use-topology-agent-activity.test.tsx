import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentActivityStatus } from '@/entities/vault-session';
import { heartbeatStatus, NO_HEARTBEAT } from '@/tests/helpers/agent-heartbeat';

const heartbeatFile = vi.hoisted(() => ({ calls: [] as string[] }));
vi.mock('../../lib/agent/agent-heartbeat', async (original) => ({
  ...(await original<typeof import('../../lib/agent/agent-heartbeat')>()),
  createVaultAgentHeartbeatStore: () => ({
    write: async () => void heartbeatFile.calls.push('write'),
    clear: async () => void heartbeatFile.calls.push('clear'),
  }),
}));
vi.mock('./agent-marks/use-agent-work', () => ({ useAgentWorkOnScreen: () => {} }));
vi.mock('@/features/mcp-connectors', () => ({ useVaultConnectors: () => ({ connectors: [], allowedHere: [] }) }));

const { useTopologyAgentActivity } = await import('./use-topology-agent-activity');

type Options = Parameters<typeof useTopologyAgentActivity>[0];

function mapOpenedWith(agentActivityStatus: AgentActivityStatus) {
  const refresh = vi.fn(async () => void heartbeatFile.calls.push('read again'));
  const vault = { status: 'loaded', handle: {}, manifest: null, refresh, agentConfigStatus: null, agentActivityStatus };
  const options = {
    topologyVaultReadModel: { vault, gitVaultPath: '/folder', ontologyInsight: null, heldGraph: null, selectedOntologyNode: null },
    agentRuntimeController: { agentRuntimeId: 'codex-acp', questionBasis: null },
    topologyAuthoring: { agentServer: { launch: null }, talkTurnActivityFrame: null, setTalkTurnActivityFrame: vi.fn() },
  } as unknown as Options;
  return renderHook(() => useTopologyAgentActivity(options)).result.current;
}

const PLANNING = { state: 'planning', summary: null, ontologySlug: null, toolName: null } as never;

describe('what the folder says an agent is doing, once its turn ends', () => {
  beforeEach(() => void (heartbeatFile.calls.length = 0));

  it('is read again after it is cleared, for a map opened while the turn ran', async () => {
    mapOpenedWith(heartbeatStatus()).handleTalkTurnActivityChange('map', null);
    await waitFor(() => expect(heartbeatFile.calls).toEqual(['clear', 'read again']));
  });

  it('is read again after a turn this map followed', async () => {
    const activity = mapOpenedWith(NO_HEARTBEAT);
    activity.handleTalkTurnActivityChange('map', PLANNING);
    activity.handleTalkTurnActivityChange('map', null);
    await waitFor(() => expect(heartbeatFile.calls.slice(-2)).toEqual(['clear', 'read again']));
  });

  it('goes on while one conversation still works, though another beside it ended', async () => {
    const activity = mapOpenedWith(NO_HEARTBEAT);
    activity.handleTalkTurnActivityChange('fix', PLANNING);
    activity.handleTalkTurnActivityChange('fix:check', PLANNING);
    activity.handleTalkTurnActivityChange('fix:check', null);
    await waitFor(() => expect(heartbeatFile.calls).toEqual(['write', 'write', 'write']));
    expect(activity.talkTurnStartedAtRef.current).not.toBeNull();
    activity.handleTalkTurnActivityChange('fix', null);
    await waitFor(() => expect(heartbeatFile.calls.slice(-2)).toEqual(['clear', 'read again']));
  });

  it('is not read again when no turn was running', async () => {
    mapOpenedWith(NO_HEARTBEAT).handleTalkTurnActivityChange('map', null);
    await waitFor(() => expect(heartbeatFile.calls).toEqual(['clear']));
  });
});
