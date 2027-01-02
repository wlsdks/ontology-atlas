import { existsSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { agentProductMark, agentProductName } from './agent-product-name';

describe('agentProductName', () => {
  it('prefers the label the agent reported', () => {
    expect(agentProductName('claude-acp', 'Claude Code 2')).toBe('Claude Code 2');
  });

  it.each([
    ['claude-acp', 'Claude Agent'],
    ['gemini', 'Gemini CLI'],
    ['claude-code', 'Claude Code'],
    ['codex-mcp-client', 'Codex'],
  ])('names id %s as %s from the bundled list or the known product names', (id, name) => {
    expect(agentProductName(id)).toBe(name);
  });

  it('names nothing for an id no list knows, so the raw id never shows', () => {
    expect(agentProductName('my-review-bot')).toBeNull();
    expect(agentProductName('  ')).toBeNull();
    expect(agentProductName(null)).toBeNull();
  });
});

describe('agentProductMark', () => {
  it.each([['kiro', 'Kiro CLI'], ['poolside', 'Poolside']])('has none for %s, whose maker allows its mark only by permission', (id, name) => {
    expect([agentProductName(id), agentProductMark(id), existsSync(`public/acp-icons/${id}.svg`)]).toEqual([name, null, false]);
  });

  it('has the file of every mark it names', () => {
    expect(['claude-acp', 'gemini', 'cline'].map((id) => existsSync(`public${agentProductMark(id)}`))).toEqual([true, true, true]);
  });
});
