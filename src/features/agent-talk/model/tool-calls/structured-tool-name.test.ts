import { describe, expect, it } from 'vitest';

import { rowTitle } from './structured-tool-name';

describe('the title a conversation row keeps', () => {
  it('keeps an MCP call by its machine name, so its label and the map still know the tool', () => {
    expect(rowTitle({
      title: 'atlas-vault: get_concepts',
      _meta: { claudeCode: { toolName: 'mcp__atlas-vault__get_concepts' } },
    })).toBe('mcp__atlas-vault__get_concepts');
  });

  it('keeps the words of any other call', () => {
    expect(rowTitle({ title: 'Read wiki/a.md', _meta: { claudeCode: { toolName: 'Read' } } })).toBe('Read wiki/a.md');
  });

  it('gives an update without a title nothing to write over the row', () => {
    expect(rowTitle({ status: 'completed', _meta: { claudeCode: { toolName: 'Read' } } })).toBeNull();
  });
});
