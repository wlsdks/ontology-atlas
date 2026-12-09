import { describe, expect, it } from 'vitest';

import type { SetupItem, SetupProblem } from '../model/harness-setup';
import { fixRequestOf } from './fix-request';
import { configPreview } from './config-preview';

const script = '.claude/hooks/block-npm-publish.sh';
const hook: SetupItem = {
  key: `hook:${script}`,
  label: script,
  path: script,
  hasContent: false,
  tools: ['claude-code'],
  bytes: null,
  ruleId: null,
  events: 'PreToolUse',
  hookStatus: 'missing',
  namedBy: '.claude/settings.json',
};
const missing: SetupProblem = { kind: 'hook-missing', key: 'k', itemKey: hook.key, path: script, tools: ['claude-code'] };
const config = `{"hooks":{"PreToolUse":[{"hooks":[{"type":"command","command":"${script}"}]}]}}`;

describe('fixRequestOf', () => {
  it('names the script, its config, its event and the calling line as the config writes it', () => {
    expect(fixRequestOf(hook, missing, configPreview('.claude/settings.json', config, hook))).toEqual({
      kind: 'hook-missing',
      script,
      config: '.claude/settings.json',
      event: 'PreToolUse',
      line: `"command": "${script}"`,
    });
  });

  it('falls back to the script itself when no line names it', () => {
    expect(fixRequestOf(hook, missing, null)).toMatchObject({ line: script });
  });

  it('names the file and the size for the Codex cap', () => {
    const agents: SetupItem = { ...hook, key: 'file:AGENTS.md', label: 'AGENTS.md', path: 'AGENTS.md', events: undefined, hookStatus: undefined, namedBy: undefined };
    const cap: SetupProblem = { kind: 'codex-cap', key: 'codex-cap', itemKey: agents.key, bytes: 40_000, tools: ['codex'] };
    expect(fixRequestOf(agents, cap, null)).toEqual({ kind: 'codex-cap', path: 'AGENTS.md', bytes: 40_000 });
  });

  it('asks for nothing where there is no problem', () => {
    expect(fixRequestOf(hook, null, null)).toBeNull();
  });
});
