import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  AGENT_ATTENTION_SETTINGS,
  DEFAULT_AGENT_ATTENTION,
  agentAttentionChanged,
  moveFormerAttentionChoices,
  readAgentAttention,
  resetAgentAttention,
  resetAllAgentAttention,
  useAgentAttention,
  writeAgentAttention,
} from './attention-preferences';

afterEach(() => window.localStorage.clear());

describe('background attention preferences', () => {
  it('turns every moment and delivery on for a person who chose nothing', () => {
    for (const setting of AGENT_ATTENTION_SETTINGS) expect(readAgentAttention(setting)).toBe(true);
    expect(agentAttentionChanged(DEFAULT_AGENT_ATTENTION)).toBe(false);
  });

  it('keeps a choice under its own key and resets it to the default', () => {
    writeAgentAttention('dock', false);
    expect(window.localStorage.getItem('atlas.feature.agentAttention.dock')).toBe('off');
    expect(readAgentAttention('dock')).toBe(false);
    resetAgentAttention('dock');
    expect(window.localStorage.getItem('atlas.feature.agentAttention.dock')).toBeNull();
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

  it('finds every choice where it stands, by the exact key a release has written', () => {
    for (const setting of AGENT_ATTENTION_SETTINGS) {
      window.localStorage.setItem(`atlas.feature.agentAttention.${setting}`, 'off');
      expect(readAgentAttention(setting), setting).toBe(false);
    }
  });
});

describe('the five choices kept before the feature had its folder', () => {
  const FORMER_KEYS = [
    'atlas.agentAttention.waiting',
    'atlas.agentAttention.finished',
    'atlas.agentAttention.failed',
    'atlas.agentAttention.systemNotification',
    'atlas.agentAttention.dock',
  ];

  it('are read as they were by the first reader of a new start, and the old keys go', async () => {
    for (const key of FORMER_KEYS) window.localStorage.setItem(key, 'off');
    vi.resetModules();
    const fresh = await import('./attention-preferences');
    for (const setting of fresh.AGENT_ATTENTION_SETTINGS) expect(fresh.readAgentAttention(setting), setting).toBe(false);
    expect(Object.keys(window.localStorage).filter((key) => FORMER_KEYS.includes(key))).toEqual([]);
  });

  it('move once: a later start leaves what the person chose since', () => {
    window.localStorage.setItem('atlas.agentAttention.dock', 'off');
    moveFormerAttentionChoices();
    writeAgentAttention('dock', true);
    moveFormerAttentionChoices();
    expect(readAgentAttention('dock')).toBe(true);
  });

  it('take what an older build stored since, over the choice before it', () => {
    writeAgentAttention('dock', true);
    window.localStorage.setItem('atlas.agentAttention.dock', 'off');
    moveFormerAttentionChoices();
    expect(readAgentAttention('dock')).toBe(false);
  });
});
