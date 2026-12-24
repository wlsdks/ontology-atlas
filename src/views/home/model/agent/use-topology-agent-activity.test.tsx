import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const heartbeatFile = vi.hoisted(() => ({ calls: [] as string[] }));
vi.mock('../../lib/agent/acp-agent-heartbeat', async (original) => ({
  ...(await original<typeof import('../../lib/agent/acp-agent-heartbeat')>()),
  createVaultAcpHeartbeatStore: () => ({
    write: async () => void heartbeatFile.calls.push('write'),
    clear: async () => void heartbeatFile.calls.push('clear'),
  }),
}));
vi.mock('./agent-marks/use-agent-work', () => ({ useAgentWorkOnScreen: () => {} }));
vi.mock('@/features/mcp-connectors', () => ({ useVaultConnectors: () => ({ connectors: [], allowedHere: [] }) }));

const { useTopologyAgentActivity } = await import('./use-topology-agent-activity');

type Options = Parameters<typeof useTopologyAgentActivity>[0];

function mapOpenedWith(heartbeat: object | null) {
  const refresh = vi.fn(async () => void heartbeatFile.calls.push('read again'));
  const vault = { status: 'loaded', handle: {}, manifest: null, refresh, agentConfigStatus: null, agentActivityStatus: { heartbeat, valid: heartbeat !== null, stale: false } };
  const options = {
    topologyVaultReadModel: { vault, gitVaultPath: '/folder', ontologyInsight: null, heldGraph: null, selectedOntologyNode: null },
    acpRuntimeController: { acpRuntimeId: 'codex-acp', investigationBasis: null },
    topologyAuthoring: { agentServer: { launch: null }, acpTurnActivityFrame: null, setAcpTurnActivityFrame: vi.fn() },
  } as unknown as Options;
  return renderHook(() => useTopologyAgentActivity(options)).result.current;
}

const PLANNING = { state: 'planning', summary: null, ontologySlug: null, toolName: null } as never;

describe('what the folder says an agent is doing, once its turn ends', () => {
  beforeEach(() => void (heartbeatFile.calls.length = 0));

  it('is read again after it is cleared, for a map opened while the turn ran', async () => {
    mapOpenedWith({ updatedAt: '2026-12-24T00:00:00.000Z' }).handleAcpTurnActivityChange(null);
    await waitFor(() => expect(heartbeatFile.calls).toEqual(['clear', 'read again']));
  });

  it('is read again after a turn this map followed', async () => {
    const activity = mapOpenedWith(null);
    activity.handleAcpTurnActivityChange(PLANNING);
    activity.handleAcpTurnActivityChange(null);
    await waitFor(() => expect(heartbeatFile.calls.slice(-2)).toEqual(['clear', 'read again']));
  });

  it('is not read again when no turn was running', async () => {
    mapOpenedWith(null).handleAcpTurnActivityChange(null);
    await waitFor(() => expect(heartbeatFile.calls).toEqual(['clear']));
  });
});
