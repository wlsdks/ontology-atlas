import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import {
  AGENT_ATTENTION_SETTINGS,
  DEFAULT_AGENT_ATTENTION,
  agentAttentionChanged,
  readAgentAttention,
  resetAgentAttention,
  resetAllAgentAttention,
  useAgentAttention,
  writeAgentAttention,
} from './agent-activity-preferences';

afterEach(() => window.localStorage.clear());

describe('background attention preferences', () => {
  it('turns every moment and delivery on for a person who chose nothing', () => {
    for (const setting of AGENT_ATTENTION_SETTINGS) expect(readAgentAttention(setting)).toBe(true);
    expect(agentAttentionChanged(DEFAULT_AGENT_ATTENTION)).toBe(false);
  });

  it('keeps a choice under its own key and resets it to the default', () => {
    writeAgentAttention('dock', false);
    expect(window.localStorage.getItem('atlas.agentAttention.dock')).toBe('off');
    expect(readAgentAttention('dock')).toBe(false);
    resetAgentAttention('dock');
    expect(window.localStorage.getItem('atlas.agentAttention.dock')).toBeNull();
    expect(readAgentAttention('dock')).toBe(true);
  });

  it('updates its readers live and hands them one object until a value changes', () => {
    const { result } = renderHook(() => useAgentAttention());
    const first = result.current;
    act(() => writeAgentAttention('finished', true));
    expect(result.current).toBe(first);
    act(() => writeAgentAttention('failed', false));
    expect(result.current.failed).toBe(false);
    expect(agentAttentionChanged(result.current)).toBe(true);
    act(() => resetAllAgentAttention());
    expect(result.current).toEqual(DEFAULT_AGENT_ATTENTION);
  });
});
