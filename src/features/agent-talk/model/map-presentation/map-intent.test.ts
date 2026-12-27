import { describe, expect, it } from 'vitest';

import { deriveTalkMapIntent } from './map-intent';

const known = new Set([
  'domains/checkout',
  'capabilities/cart',
  'capabilities/order',
]);

describe('tool call -> map intent', () => {
  it('focuses the exact concept named by get_concept in the current turn', () => {
    expect(
      deriveTalkMapIntent(
        [
          { kind: 'user', id: 'u1', text: '주문 찾아줘' },
          {
            kind: 'tool',
            id: 't1',
            title: 'mcp__atlas-vault__get_concept',
            toolKind: 'read',
            status: 'pending',
            rawInput: { slug: 'capabilities/order' },
          },
        ],
        known,
      ),
    ).toEqual({ kind: 'focus', slug: 'capabilities/order', toolCallId: 't1' });
  });

  it('keeps the exact find_path intent even if the agent reads another concept afterwards', () => {
    expect(
      deriveTalkMapIntent(
        [
          { kind: 'user', id: 'u1', text: '장바구니와 주문 연결 보여줘' },
          {
            kind: 'tool',
            id: 't1',
            title: 'mcp__atlas-vault__find_path',
            toolKind: 'read',
            status: 'completed',
            rawInput: { from: 'capabilities/cart', to: 'capabilities/order' },
          },
          {
            kind: 'tool',
            id: 't2',
            title: 'mcp__atlas-vault__get_concept',
            toolKind: 'read',
            status: 'pending',
            rawInput: { slug: 'capabilities/cart' },
          },
        ],
        known,
      ),
    ).toEqual({
      kind: 'path',
      from: 'capabilities/cart',
      to: 'capabilities/order',
      toolCallId: 't1',
    });
  });

  it('accepts the existing self-read ontology-atlas server name', () => {
    expect(
      deriveTalkMapIntent(
        [
          { kind: 'user', id: 'u1', text: '찾아줘' },
          {
            kind: 'tool',
            id: 't1',
            title: 'mcp__ontology-atlas__get_concept',
            toolKind: 'read',
            status: 'completed',
            rawInput: { slug: 'domains/checkout' },
          },
        ],
        known,
      ),
    ).toEqual({ kind: 'focus', slug: 'domains/checkout', toolCallId: 't1' });
  });

  it('reads Codex dotted MCP titles only through their matching envelope', () => {
    expect(
      deriveTalkMapIntent(
        [
          { kind: 'user', id: 'u1', text: '찾아줘' },
          {
            kind: 'tool',
            id: 't1',
            title: 'mcp.ontology-atlas.get_concept',
            toolKind: 'execute',
            status: 'completed',
            rawInput: {
              server: 'ontology-atlas',
              tool: 'get_concept',
              arguments: { slug: 'domains/checkout' },
            },
          },
        ],
        known,
      ),
    ).toEqual({ kind: 'focus', slug: 'domains/checkout', toolCallId: 't1' });
  });

  it('fails closed for unknown slugs and foreign same-named tools', () => {
    expect(
      deriveTalkMapIntent(
        [
          { kind: 'user', id: 'u1', text: '찾아줘' },
          {
            kind: 'tool',
            id: 't1',
            title: 'mcp__other__get_concept',
            toolKind: 'read',
            status: 'completed',
            rawInput: { slug: 'capabilities/order' },
          },
          {
            kind: 'tool',
            id: 't2',
            title: 'mcp__atlas-vault__get_concept',
            toolKind: 'read',
            status: 'completed',
            rawInput: { slug: 'capabilities/not-here' },
          },
        ],
        known,
      ),
    ).toBeNull();
  });

  it('does not reuse a previous turn or infer intent from prose', () => {
    expect(
      deriveTalkMapIntent(
        [
          { kind: 'user', id: 'u1', text: '주문 찾아줘' },
          {
            kind: 'tool',
            id: 't1',
            title: 'mcp__atlas-vault__get_concept',
            toolKind: 'read',
            status: 'completed',
            rawInput: { slug: 'capabilities/order' },
          },
          { kind: 'user', id: 'u2', text: '이번에는 설명만 해줘' },
          { kind: 'agent', id: 'a2', text: 'capabilities/cart 를 지도에서 보세요.' },
        ],
        known,
      ),
    ).toBeNull();
  });

  it('focuses the one slug a single-slug get_concepts read names', () => {
    expect(
      deriveTalkMapIntent(
        [
          { kind: 'user', id: 'u1', text: 'find the order' },
          {
            kind: 'tool',
            id: 't1',
            title: 'mcp__atlas-vault__get_concepts',
            toolKind: 'read',
            status: 'completed',
            rawInput: { slugs: ['capabilities/order'] },
          },
        ],
        known,
      ),
    ).toEqual({ kind: 'focus', slug: 'capabilities/order', toolCallId: 't1' });
  });

  it('leaves the map alone for a get_concepts read of several slugs', () => {
    expect(
      deriveTalkMapIntent(
        [
          { kind: 'user', id: 'u1', text: 'read both' },
          {
            kind: 'tool',
            id: 't1',
            title: 'mcp__atlas-vault__get_concepts',
            toolKind: 'read',
            status: 'completed',
            rawInput: { slugs: ['capabilities/order', 'capabilities/cart'] },
          },
        ],
        known,
      ),
    ).toBeNull();
  });

  it('draws the path a query_ontology path read names, and ignores its other operations', () => {
    const pathRead = (operation: string) => deriveTalkMapIntent(
      [
        { kind: 'user', id: 'u1', text: 'how do cart and order connect' },
        {
          kind: 'tool',
          id: 't1',
          title: 'mcp__atlas-vault__query_ontology',
          toolKind: 'read',
          status: 'completed',
          rawInput: { operation, from: 'capabilities/cart', to: 'capabilities/order' },
        },
      ],
      known,
    );
    expect(pathRead('path')).toEqual({
      kind: 'path',
      from: 'capabilities/cart',
      to: 'capabilities/order',
      toolCallId: 't1',
    });
    expect(pathRead('explain_relation')).toBeNull();
  });
});
