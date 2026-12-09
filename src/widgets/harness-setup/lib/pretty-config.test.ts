import { describe, expect, it } from 'vitest';

import { prettyConfig } from './pretty-config';

describe('prettyConfig', () => {
  const settings = JSON.stringify({
    hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: '"$DIR/.claude/hooks/gone.sh"' }] }] },
  });

  it('re-indents JSON to two spaces, the same every time, and finds the naming line', () => {
    const once = prettyConfig('.claude/settings.json', settings, '.claude/hooks/gone.sh');
    expect(once.format).toBe('json');
    expect(once.lines[0]).toBe('{');
    expect(once.lines[1]).toBe('  "hooks": {');
    expect(once.lines[once.hit!]).toContain('.claude/hooks/gone.sh');
    expect(prettyConfig('.claude/settings.json', once.lines.join('\n'), '.claude/hooks/gone.sh')).toEqual(once);
  });

  it('finds a needle the JSON writes escaped', () => {
    const preview = prettyConfig('.claude/settings.json', settings, '"$DIR/.claude/hooks/gone.sh"');
    expect(preview.hit).not.toBeNull();
  });

  it('passes TOML and broken JSON through as written', () => {
    const toml = '[hooks]\ncommand = "bash .codex/hooks/x.sh"\n';
    expect(prettyConfig('.codex/config.toml', toml, '.codex/hooks/x.sh')).toEqual({
      lines: ['[hooks]', 'command = "bash .codex/hooks/x.sh"'],
      hit: 1,
      format: 'text',
    });
    expect(prettyConfig('a.json', '{ nope', null)).toEqual({ lines: ['{ nope'], hit: null, format: 'text' });
  });

  it('has no hit when no line names the needle', () => {
    expect(prettyConfig('a.json', '{}', 'x.sh').hit).toBeNull();
  });
});
