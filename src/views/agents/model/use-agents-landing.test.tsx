import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const vault = vi.hoisted(() => ({ state: { handle: null as object | null } }));
vi.mock('@/entities/vault-session', () => ({ useLocalVaultState: () => vault.state }));

import { useAgentsLanding } from './use-agents-landing';

describe('useAgentsLanding', () => {
  it('lands on the agents, and stays there while a tab is chosen on the open page', () => {
    vault.state = { handle: { name: 'shop' } };
    const { result, rerender } = renderHook(() => useAgentsLanding());
    expect(result.current.landing).toBe('agents');
    result.current.remember('mcp');
    rerender();
    expect(result.current.landing).toBe('agents');
  });

  it('comes back to the tab the person chose, in that folder only', () => {
    vault.state = { handle: { name: 'kept' } };
    const first = renderHook(() => useAgentsLanding());
    first.result.current.remember('models');
    first.unmount();
    const { result, rerender } = renderHook(() => useAgentsLanding());
    expect(result.current.landing).toBe('models');

    vault.state = { handle: { name: 'other' } };
    rerender();
    expect(result.current.landing).toBe('agents');
  });
});
