import { describe, expect, it } from 'vitest';

import { projectedPart, readableProjection } from './projected-file';

describe('projectedPart', () => {
  it('names the files Atlas reads only part of, and none for a text file', () => {
    expect(projectedPart('.claude/settings.json')).toBe('claude-settings');
    expect(projectedPart('.codex/hooks.json')).toBe('codex-hooks');
    expect(projectedPart('.mcp.json')).toBe('mcp-servers');
    expect(projectedPart('.codex/config.toml')).toBe('toml-mcp-headers');
    expect(projectedPart('package.json')).toBe('package-scripts');
    expect(projectedPart('AGENTS.md')).toBeNull();
    expect(projectedPart('.claude/hooks/guard.sh')).toBeNull();
  });
});

describe('readableProjection', () => {
  it('lays a one-line settings summary out on lines and shows permission rules as counts', () => {
    const text = '{"hooks":{"PreToolUse":[{"hooks":[{"command":"a.sh"}]}]},"permissions":{"deny":["","",""],"allow":[]}}';
    const lines = readableProjection('claude-settings', text).split('\n');
    expect(lines.length).toBeGreaterThan(5);
    expect(lines).toContain('    "deny": 3,');
    expect(lines).toContain('    "allow": 0');
    expect(lines.some((line) => line.includes('"command": "a.sh"'))).toBe(true);
  });

  it('keeps header lines and unparsable text as given', () => {
    expect(readableProjection('toml-mcp-headers', '[mcp_servers.a]\n[mcp_servers.b]')).toBe('[mcp_servers.a]\n[mcp_servers.b]');
    expect(readableProjection('codex-hooks', '')).toBe('');
  });
});
