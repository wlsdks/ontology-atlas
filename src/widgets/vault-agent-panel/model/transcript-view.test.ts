import { describe, expect, it } from 'vitest';

import type { AgentEvent } from '@/features/vault-agent';

type ToolCallRecord = Extract<AgentEvent, { kind: 'toolLine' }>['call'];

import { piecesOf, subjectEchoes, toolRowsOf } from './transcript-view';

const NAMES = new Map([
  ['capabilities/mcp-tool-server', { title: 'MCP tool server', kind: 'capability' }],
  ['capabilities/vault-validation', { title: 'Vault validation', kind: 'capability' }],
  ['domains/agent-access', { title: 'Agent access', kind: 'domain' }],
]);

function line(call: Partial<ToolCallRecord>, running = false): Extract<AgentEvent, { kind: 'toolLine' }> {
  return {
    kind: 'toolLine',
    call: { id: 'c1', name: 'get_concepts', args: {}, target: '', sentChars: 0, outcome: 'ok', summary: '', ...call },
    ...(running ? { running: true as const } : {}),
  };
}

describe('subjectEchoes', () => {
  it('shows no subject while the header names the same one', () => {
    expect(subjectEchoes(['a', 'a'], 'a')).toEqual([false, false]);
  });

  it('shows a different subject once per run of questions about it', () => {
    expect(subjectEchoes(['b', 'b', 'a', 'c', null], 'a')).toEqual([true, false, false, true, true]);
  });
});

describe('toolRowsOf', () => {
  it('names a read by the product word and the concepts by their titles', () => {
    const [row] = toolRowsOf(
      [line({ args: { slugs: ['capabilities/mcp-tool-server'] }, target: '1 slugs', sentChars: 6153 })],
      NAMES,
      false,
    );
    expect(row).toMatchObject({ labelKey: 'read', titles: ['MCP tool server'], fallback: null, outcome: 'done', sentChars: 6153 });
  });

  it('counts the concepts past the first two', () => {
    const [row] = toolRowsOf(
      [line({ args: { slugs: ['capabilities/mcp-tool-server', 'capabilities/vault-validation', 'domains/agent-access'] } })],
      NAMES,
      false,
    );
    expect(row).toMatchObject({ titles: ['MCP tool server', 'Vault validation'], moreCount: 1 });
  });

  it.each([
    [line({}, true), true, 'running'],
    [line({}, true), false, 'cancelled'],
    [line({ outcome: 'blocked-write' }), false, 'waits'],
    [line({ outcome: 'error' }), false, 'failed'],
    [line({ outcome: 'args-invalid' }), false, 'failed'],
  ] as const)('ends a row in its outcome (%#)', (event, turnRunning, outcome) => {
    expect(toolRowsOf([event], NAMES, turnRunning)[0]?.outcome).toBe(outcome);
  });

  it('keeps a target that is no concept as plain text', () => {
    const [row] = toolRowsOf([line({ name: 'read_source', target: 'src/a.ts' })], NAMES, false);
    expect(row).toMatchObject({ labelKey: 'readSource', titles: [], fallback: 'src/a.ts' });
  });

  it('folds identical consecutive calls into one row with a count', () => {
    const rows = toolRowsOf(
      [line({ id: 'a', name: 'read_source', target: 'x', sentChars: 10 }), line({ id: 'b', name: 'read_source', target: 'x', sentChars: 5 })],
      NAMES,
      false,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ repeat: 2, sentChars: 15 });
  });
});

describe('piecesOf', () => {
  it('gathers consecutive tool lines into one run between the words around them', () => {
    const events: AgentEvent[] = [
      { kind: 'user', text: 'q', screenContext: { focusedSlug: null, focusedTitle: null, focusedKind: null, lenses: [], projectTitle: null, visibleNodeCount: 0 } },
      line({ id: 'a' }),
      line({ id: 'b' }),
      { kind: 'assistant', paragraphs: [], grounding: 'grounded' },
    ];
    expect(piecesOf(events).map((piece) => piece.kind)).toEqual(['event', 'tools', 'event']);
  });
});
