import { describe, expect, it } from 'vitest';

import { causeChain } from './cause-chain';

describe('causeChain', () => {
  const hook = { label: '.claude/hooks/gone.sh', events: 'PreToolUse', namedBy: '.claude/settings.json' };

  it('breaks only the link to a script the disk lacks', () => {
    const missing = causeChain({ ...hook, hookStatus: 'missing' })!;
    expect(missing.brokenLink).toBe(1);
    expect(missing.nodes.map((node) => node.broken)).toEqual([false, false, true]);
    expect(missing.nodes.map((node) => node.value)).toEqual(['PreToolUse', '.claude/settings.json', '.claude/hooks/gone.sh']);
    for (const hookStatus of ['wired', 'unresolved', undefined] as const) {
      const chain = causeChain({ ...hook, hookStatus })!;
      expect(chain.brokenLink).toBeNull();
      expect(chain.nodes.some((node) => node.broken)).toBe(false);
    }
  });

  it('has no chain for what no config calls on an event', () => {
    expect(causeChain({ label: 'AGENTS.md' })).toBeNull();
    expect(causeChain({ label: 'x.sh', events: 'PreToolUse' })).toBeNull();
  });
});
