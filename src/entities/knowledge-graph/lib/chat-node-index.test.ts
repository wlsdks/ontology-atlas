import { describe, expect, it } from 'vitest';

import { buildChatNodeIndex } from './chat-node-index';
import type { KnowledgeGraphNode } from '../model/knowledge-graph';

/** The map's name and the agent's name for one node, as seen in the installed app. */
const CANVAS_ID = 'domain:example-domain';
const AGENT_SLUG = 'domains/example-domain';

const node = (over: Partial<KnowledgeGraphNode> = {}): KnowledgeGraphNode =>
  ({
    id: CANVAS_ID,
    title: 'Example domain',
    display: '예시 영역',
    kind: 'domain',
    projectIds: [],
    evidenceIds: [],
    agentSlug: AGENT_SLUG,
    ...over,
  }) as KnowledgeGraphNode;

describe('chat names to map nodes', () => {
  it('finds a map node by the name the agent uses', () => {
    expect(buildChatNodeIndex([node()]).get(AGENT_SLUG)).toBe(CANVAS_ID);
  });

  it('finds a map node by its map id', () => {
    expect(buildChatNodeIndex([node()]).get(CANVAS_ID)).toBe(CANVAS_ID);
  });

  it('indexes a derived node without an agent name by map id only', () => {
    const index = buildChatNodeIndex([node({ agentSlug: null })]);
    expect([...index.keys()]).toEqual([CANVAS_ID]);
  });

  it('trims surrounding whitespace', () => {
    expect(buildChatNodeIndex([node({ agentSlug: `  ${AGENT_SLUG}  ` })]).get(AGENT_SLUG)).toBe(
      CANVAS_ID,
    );
  });

  it('skips empty names', () => {
    const index = buildChatNodeIndex([node({ agentSlug: '   ' })]);
    expect(index.has('')).toBe(false);
    expect([...index.keys()]).toEqual([CANVAS_ID]);
  });

  it('keeps the first node when two share a name', () => {
    const index = buildChatNodeIndex([
      node(),
      node({ id: 'capability:other', agentSlug: AGENT_SLUG }),
    ]);
    expect(index.get(AGENT_SLUG)).toBe(CANVAS_ID);
  });

  it('skips entries without an id', () => {
    expect(buildChatNodeIndex([node({ id: '' })]).size).toBe(0);
  });

  it('returns an empty index for empty input', () => {
    expect(buildChatNodeIndex(null).size).toBe(0);
    expect(buildChatNodeIndex([]).size).toBe(0);
  });
});
