import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { modeKeepsGate } from '@/features/acp-session/model/session-choices/mode-safety';

/**
 * A mode that lets writes go unasked is the person's own to choose, in the program: Atlas offers none, and says so in
 * the chat where one is turned on there.
 */
const TALK = readFileSync(join(import.meta.dirname, '..', '..', '..', 'src/features/acp-session/model/talk/use-talk-session.ts'), 'utf8');

describe('modes that let writes go unasked', () => {
  it('are told from those that ask, by the names the programs give them', () => {
    const named = ['default', 'plan', 'dontAsk', 'read-only', 'acceptEdits', 'auto', 'bypassPermissions', 'workspace-write', 'agent-full-access'];
    expect(named.filter(modeKeepsGate)).toEqual(['default', 'plan', 'dontAsk', 'read-only']);
  });

  it('are none of those a chat offers', () => {
    const offered = /const OPEN_MODES = \[([^\]]*)\]/.exec(TALK)?.[1]?.match(/'([^']+)'/g)?.map((name) => name.slice(1, -1)) ?? [];
    expect(offered).toContain('plan');
    expect(offered.filter((mode) => !modeKeepsGate(mode))).toEqual([]);
  });
});
