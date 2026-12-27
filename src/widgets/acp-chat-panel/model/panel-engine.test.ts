import { expect, it } from 'vitest';

import { IS_CODEX_IN_TERMINAL } from '@/shared/config/agent/codex-in-terminal';

import { isRoundInTerminal, panelEngineOf, panelNameOf } from './panel-engine';

it('gives each program its own switch, and leaves every other agent alone', () => {
  const engines = (claude: boolean, codex: boolean) => ['claude-acp', 'codex-acp', 'gemini'].map((id) => panelEngineOf(id, { 'claude-code': claude, codex }));
  expect(engines(true, false)).toEqual(['talk', 'acp', 'acp']);
  expect(engines(false, true)).toEqual(['acp', 'talk', 'acp']);
  expect(IS_CODEX_IN_TERMINAL, 'until Atlas can open one').toBe(false);
});

it('names the program that runs in the terminal', () => {
  expect(panelNameOf('codex-acp', 'Codex CLI', 'talk')).toBe('Codex');
  expect(panelNameOf('claude-acp', 'Claude Agent', 'talk')).toBe('Claude Code');
  expect(panelNameOf('codex-acp', 'Codex CLI', 'acp')).toBe('Codex CLI');
});

it('never runs a round of Codex as one of Claude Code', () => {
  expect(isRoundInTerminal('codex-acp')).toBe(false);
});
