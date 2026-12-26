import { describe, expect, it, vi } from 'vitest';

import { agentDisplayName } from './agent-display-name';

vi.mock('@/shared/config/agent/claude-in-terminal', () => ({ IS_CLAUDE_IN_TERMINAL: false }));

describe('agentDisplayName', () => {
  it.each([
    ['codex-acp', 'Codex'],
    [' Claude-ACP ', 'Claude Agent'],
  ])('turns internal id "%s" into product name %s, however it is spelled', (raw, expected) => {
    expect(agentDisplayName(raw)).toBe(expected);
  });

  it('keeps the name an unknown agent announced for itself', () => {
    expect(agentDisplayName('my-review-agent')).toBe('my-review-agent');
    expect(agentDisplayName('constructor')).toBe('constructor');
  });

  it('never invents a name for an empty one', () => {
    expect(agentDisplayName(null)).toBeNull();
    expect(agentDisplayName('   ')).toBeNull();
  });
});
