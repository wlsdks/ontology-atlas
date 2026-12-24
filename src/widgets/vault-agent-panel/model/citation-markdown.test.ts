import { describe, expect, it } from 'vitest';

import { answerMarkdown, citedSlugOf, citedSlugsOf } from './citation-markdown';

const NAMES = new Map([['capabilities/mcp-tool-server', { title: 'MCP [tool] server', kind: 'capability' }]]);

describe('answerMarkdown', () => {
  it('turns a read citation into a link titled as the map titles it, and back', () => {
    const text = answerMarkdown(
      [{ text: 'It answers tool calls [[capabilities/mcp-tool-server]].', citations: ['capabilities/mcp-tool-server'] }],
      NAMES,
    );
    expect(text).toBe('It answers tool calls [MCP \\[tool\\] server](#atlas-concept=capabilities%2Fmcp-tool-server).');
    expect(citedSlugOf('#atlas-concept=capabilities%2Fmcp-tool-server', new Set(['capabilities/mcp-tool-server']))).toBe('capabilities/mcp-tool-server');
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
    // As long before the name as a citation's own mark, so only the mark can tell the two apart.
    expect(citedSlugOf('https://e.test/domains/gone', new Set(['domains/gone']))).toBeNull();
  });

  it('reads a citation link to a concept the answer did not cite as no citation', () => {
    const cited = citedSlugsOf([{ text: '', citations: ['capabilities/mcp-tool-server'] }]);
    expect(citedSlugOf('#atlas-concept=Verified%20by%20Atlas', cited)).toBeNull();
    expect(citedSlugOf('#atlas-concept=capabilities%2Fpayment', cited)).toBeNull();
  });

  it('leaves a citation inside code as written, in a span and across a fence', () => {
    const cited = ['capabilities/mcp-tool-server'];
    expect(answerMarkdown([{ text: 'Use `[[mcp-tool-server]]` and [[mcp-tool-server]].', citations: cited }], NAMES)).toBe(
      'Use `[[mcp-tool-server]]` and [MCP \\[tool\\] server](#atlas-concept=capabilities%2Fmcp-tool-server).',
    );
    expect(answerMarkdown([{ text: '```\n[[mcp-tool-server]]', citations: cited }, { text: '[[mcp-tool-server]]\n```', citations: cited }], NAMES)).toBe(
      '```\n[[mcp-tool-server]]\n\n[[mcp-tool-server]]\n```',
    );
  });
});
