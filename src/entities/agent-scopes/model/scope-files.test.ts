import { describe, expect, it } from 'vitest';

import table from '../../../../tests/fixtures/harness-scope-files.json';
import type { ScopeName, ScopeTool } from '@/shared/lib/harness-scopes/tauri-harness-scopes';

import { hookFilePattern, SCOPE_FILES } from './scope-files';

/** Each tool's scopes, widest reach first, as the popup stacks them. */
const SCOPES_BY_REACH: Record<ScopeTool, readonly ScopeName[]> = {
  'claude-code': ['managed', 'user', 'project', 'local'],
  codex: ['system', 'user', 'project'],
};

describe('agent settings file catalogue', () => {
  it('names the same files, in the same order and patterns, as the native reader', () => {
    expect(SCOPE_FILES).toEqual(table.files);
  });

  it('gives every scope in the popup stack a hook file, and Codex no Local file', () => {
    for (const tool of ['claude-code', 'codex'] as const) {
      for (const scope of SCOPES_BY_REACH[tool]) {
        expect(hookFilePattern(tool, scope, 'macos'), `${tool} ${scope}`).not.toBeNull();
      }
    }
    expect(hookFilePattern('codex', 'local', 'linux')).toBeNull();
    expect(hookFilePattern('codex', 'user', 'windows')).toBe('%USERPROFILE%\\.codex\\hooks.json');
  });
});
