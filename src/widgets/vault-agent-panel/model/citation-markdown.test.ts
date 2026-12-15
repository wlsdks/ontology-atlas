import { describe, expect, it } from 'vitest';

import { answerMarkdown, citedSlugOf } from './citation-markdown';

const NAMES = new Map([['capabilities/mcp-tool-server', { title: 'MCP [tool] server', kind: 'capability' }]]);

describe('answerMarkdown', () => {
  it('turns a read citation into a link titled as the map titles it, and back', () => {
    const text = answerMarkdown(
      [{ text: 'It answers tool calls [[capabilities/mcp-tool-server]].', citations: ['capabilities/mcp-tool-server'] }],
      NAMES,
    );
    expect(text).toBe('It answers tool calls [MCP \\[tool\\] server](#atlas-concept=capabilities%2Fmcp-tool-server).');
    expect(citedSlugOf('#atlas-concept=capabilities%2Fmcp-tool-server')).toBe('capabilities/mcp-tool-server');
  });

  it('matches a citation written by the last part of its name', () => {
    expect(answerMarkdown([{ text: '[[mcp-tool-server]]', citations: ['capabilities/mcp-tool-server'] }], NAMES)).toContain('#atlas-concept=');
  });

  it('keeps a name the agent never read as plain text', () => {
    expect(answerMarkdown([{ text: 'See [[elsewhere]].', citations: [] }], NAMES)).toBe('See elsewhere.');
  });

  it('gives a concept the map no longer holds the last part of its name', () => {
    expect(answerMarkdown([{ text: '[[domains/gone]]', citations: ['domains/gone'] }], NAMES)).toBe('[gone](#atlas-concept=domains%2Fgone)');
  });

  it('reads no other link as a citation', () => {
    expect(citedSlugOf('https://example.com')).toBeNull();
  });
});
