import { describe, expect, it } from 'vitest';

import { causeChain } from './cause-chain';

describe('causeChain', () => {
  const hook = { label: '.claude/hooks/gone.sh', events: 'PreToolUse', namedBy: '.claude/settings.json' };

  it('breaks only the link to a script the disk lacks', () => {
    const missing = causeChain({ ...hook, hookStatus: 'missing' })!;
    expect(missing.links).toEqual(['whole', 'broken']);
    expect(missing.nodes.map((node) => node.broken)).toEqual([false, false, true]);
    expect(missing.nodes.map((node) => node.value)).toEqual(['PreToolUse', '.claude/settings.json', '.claude/hooks/gone.sh']);
    for (const hookStatus of ['wired', undefined] as const) {
      const chain = causeChain({ ...hook, hookStatus })!;
      expect(chain.links).toEqual(['whole', 'whole']);
      expect(chain.nodes.some((node) => node.broken)).toBe(false);
    }
  });

  it('leaves the link to a command or an outside path unchecked, never whole or broken', () => {
    const outside = causeChain({ ...hook, label: '/usr/local/bin/guard.sh', hookStatus: 'unresolved' })!;
    expect(outside.links).toEqual(['whole', 'unchecked']);
    expect(outside.nodes.some((node) => node.broken)).toBe(false);
  });

  it('has no chain for what no config calls on an event', () => {
    expect(causeChain({ label: 'AGENTS.md' })).toBeNull();
    expect(causeChain({ label: 'x.sh', events: 'PreToolUse' })).toBeNull();
  });
});
