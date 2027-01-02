import { describe, expect, it } from 'vitest';

import { hookScriptPath } from './hook-wiring';

describe('hookScriptPath', () => {
  it('strips the documented project-directory prefix so the path can be tested on disk', () => {
    expect(hookScriptPath('"${CLAUDE_PROJECT_DIR:-.}/.claude/hooks/block-unsafe-git.sh"')).toBe(
      '.claude/hooks/block-unsafe-git.sh',
    );
    expect(hookScriptPath('$CLAUDE_PROJECT_DIR/.claude/hooks/fast-sensor.sh')).toBe(
      '.claude/hooks/fast-sensor.sh',
    );
    expect(hookScriptPath('bash .codex/hooks/block-npm-publish.sh')).toBe(
      '.codex/hooks/block-npm-publish.sh',
    );
  });

  it('refuses a path that still carries a variable rather than guessing where it points', () => {
    // An unexpanded variable cannot be checked on disk, so it is unresolved.
    expect(hookScriptPath('bash $HOOKS_DIR/guard.sh')).toBeNull();
  });

  it.each([
    'bash C:/hooks/guard.sh',
    String.raw`"C:\Users\me\guard.py"`,
    String.raw`python .claude\hooks\guard.py`,
    'node %USERPROFILE%/.claude/guard.js',
  ])('reads no path below the repository in %s, as Windows spells it', (command) => {
    expect(hookScriptPath(command)).toBeNull();
  });

  it.each([
    ['"$CLAUDE_PROJECT_DIR"/.claude/hooks/session-length.sh', '.claude/hooks/session-length.sh'],
    ['${CLAUDE_PROJECT_DIR}/.claude/hooks/x.sh', '.claude/hooks/x.sh'],
    ['node scripts/hooks/check.mjs --strict', 'scripts/hooks/check.mjs'],
    ['./scripts/guard.sh', 'scripts/guard.sh'],
  ])('resolves the script %s runs', (command, path) => {
    expect(hookScriptPath(command)).toBe(path);
  });

  it.each([
    'echo hello',
    'pnpm lint:changed',
    'npx prettier --write src/index.js',
    "osascript -e 'display notification \"done\"'",
  ])('returns null for %s, which runs no script of its own', (command) => {
    expect(hookScriptPath(command)).toBeNull();
  });
});
