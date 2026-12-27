import { expect, it } from 'vitest';

import { panelNameOf } from './panel-name';

it('names the program that runs in the terminal', () => {
  expect(panelNameOf('codex-acp', 'Codex CLI')).toBe('Codex');
  expect(panelNameOf('claude-acp', 'Claude Agent')).toBe('Claude Code');
});
