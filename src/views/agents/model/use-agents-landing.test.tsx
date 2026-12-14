import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const vault = vi.hoisted(() => ({
  state: {
    status: 'loaded' as string,
    handle: null as object | null,
    agentConfigStatus: null as { mcpJson: boolean; codexConfig: boolean; mcpJsonValid?: boolean } | null,
  },
}));
vi.mock('@/entities/vault-session', () => ({ useLocalVaultState: () => vault.state }));

import { useAgentsLanding } from './use-agents-landing';

const none = { mcpJson: false, codexConfig: false };
const connected = { mcpJson: true, mcpJsonValid: true, codexConfig: false };

describe('useAgentsLanding', () => {
  it('keeps the MCP landing after a Connect writes the config, so the page does not move under the press', () => {
    const folder = { name: 'shop' };
    vault.state = { status: 'loaded', handle: folder, agentConfigStatus: none };
    const { result, rerender } = renderHook(() => useAgentsLanding());
    expect(result.current).toBe('mcp');

    vault.state = { status: 'loaded', handle: folder, agentConfigStatus: connected };
    rerender();
    expect(result.current).toBe('mcp');
  });

  it('reads another folder again, and lands on the chat agents before a folder is read', () => {
    vault.state = { status: 'loading', handle: null, agentConfigStatus: null };
    const { result, rerender } = renderHook(() => useAgentsLanding());
    expect(result.current).toBe('agents');

    vault.state = { status: 'loaded', handle: { name: 'a' }, agentConfigStatus: none };
    rerender();
    expect(result.current).toBe('mcp');

    vault.state = { status: 'loaded', handle: { name: 'b' }, agentConfigStatus: connected };
    rerender();
    expect(result.current).toBe('agents');
  });
});
