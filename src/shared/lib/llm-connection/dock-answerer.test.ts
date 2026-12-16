import { describe, expect, it } from 'vitest';

import { resolveDockAnswerer } from './dock-answerer';

describe('resolveDockAnswerer', () => {
  it('without a choice keeps the default rule: a ready coding agent, else the first direct connection', () => {
    expect(resolveDockAnswerer({ chosen: 'automatic', codingAgentReady: true, directProviders: ['anthropic'] })).toBe('coding-agent');
    expect(resolveDockAnswerer({ chosen: 'automatic', codingAgentReady: false, directProviders: ['local', 'anthropic'] })).toBe('local');
    expect(resolveDockAnswerer({ chosen: 'automatic', codingAgentReady: false, directProviders: [] })).toBeNull();
  });

  it('lets a chosen key or local model answer while a coding agent is ready', () => {
    expect(resolveDockAnswerer({ chosen: 'openai', codingAgentReady: true, directProviders: ['anthropic', 'openai'] })).toBe('openai');
    expect(resolveDockAnswerer({ chosen: 'local', codingAgentReady: true, directProviders: ['local'] })).toBe('local');
  });

  it('falls back to the default rule when the chosen answerer is no longer set up', () => {
    expect(resolveDockAnswerer({ chosen: 'gemini', codingAgentReady: true, directProviders: ['anthropic'] })).toBe('coding-agent');
    expect(resolveDockAnswerer({ chosen: 'gemini', codingAgentReady: false, directProviders: ['anthropic'] })).toBe('anthropic');
    expect(resolveDockAnswerer({ chosen: 'coding-agent', codingAgentReady: false, directProviders: ['anthropic'] })).toBe('anthropic');
  });

  it('holds a chosen direct connection while the keychain is still being read', () => {
    expect(resolveDockAnswerer({ chosen: 'anthropic', codingAgentReady: true, directProviders: null })).toBe('anthropic');
  });
});
